import { and, eq, inArray, isNull } from "@openstatus/db";
import {
  type Workspace,
  page,
  pageSubscriber,
  pageSubscriberToPageComponent,
  selectPageSubscriberSchema,
  selectWorkspaceSchema,
} from "@openstatus/db/src/schema";
import { assertSafeUrl } from "@openstatus/utils";

import { emitAudit } from "../audit";
import {
  type DB,
  type ServiceContext,
  getReadDb,
  dbOnlyContext,
} from "../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";

/**
 * Page-in-workspace guard with the owning workspace eagerly loaded — so
 * callers that need to plan-gate off `workspace.limits` don't have to
 * issue a second query.
 */
export async function loadPageForWorkspace(args: {
  tx: DB;
  pageId: number;
  workspaceId: number;
}) {
  const row = await args.tx.query.page.findFirst({
    where: and(
      eq(page.workspaceId, args.workspaceId),
      eq(page.id, args.pageId),
    ),
    with: { workspace: true },
  });
  if (!row) {
    throw new NotFoundError("page", args.pageId);
  }
  return row;
}

/**
 * Plan-gate: enterprise / Pro plans have `status-subscribers: true`; free
 * plan is `false`. Preserves the legacy FORBIDDEN semantics (not 429) —
 * it's not a rate limit, the feature is a tier upsell.
 */
export function assertSubscribersAllowed(workspace: Workspace): void {
  if (!workspace.limits["status-subscribers"]) {
    throw new ForbiddenError("Upgrade to use status subscribers");
  }
}

/**
 * Parse a `workspace` row (from a drizzle relational `with: { workspace: true }`
 * fetch) into the schema-validated `Workspace` shape that `ServiceContext`
 * expects. The raw row carries `limits` as a JSON string; the schema parses
 * it into the structured limits object.
 */
export function parseWorkspaceForContext(workspaceRow: unknown): Workspace {
  const parsed = selectWorkspaceSchema.safeParse(workspaceRow);
  if (!parsed.success) {
    throw new ValidationError("Workspace data is invalid");
  }
  return parsed.data;
}

export type ResolvedSubscriber = {
  row: typeof pageSubscriber.$inferSelect;
  pageData: {
    id: number;
    title: string;
    slug: string;
    customDomain: string | null;
    workspace: Workspace;
  };
  components: number[];
};

/**
 * Token-addressed lookup used by every public-facing subscriber verb
 * (`verify`, `getByToken`, `updateScope`, `unsubscribe`). Returns the
 * subscriber row, the parsed page+workspace (so callers can build a
 * `ServiceContext` for audit emission), and the current component-id
 * scope. Returns `null` if the token doesn't resolve, or if the
 * optional `domain` doesn't match the page slug or its custom domain —
 * we don't distinguish those two failures (no leak of which pages exist
 * for a given token).
 */
export async function resolveSubscriberByToken(args: {
  db?: DB;
  token: string;
  domain?: string;
}): Promise<ResolvedSubscriber | null> {
  const readDb = getReadDb(dbOnlyContext(args.db));
  const subscription = await readDb.query.pageSubscriber.findFirst({
    where: eq(pageSubscriber.token, args.token),
    with: {
      page: { with: { workspace: true } },
      components: true,
    },
  });
  if (!subscription) return null;

  if (args.domain) {
    const domainLower = args.domain.toLowerCase();
    const pageSlugLower = subscription.page.slug.toLowerCase();
    const customDomainLower = subscription.page.customDomain?.toLowerCase();
    if (domainLower !== pageSlugLower && domainLower !== customDomainLower) {
      return null;
    }
  }

  const workspace = parseWorkspaceForContext(subscription.page.workspace);
  const { components, page: pageRow, ...row } = subscription;
  return {
    row,
    pageData: {
      id: pageRow.id,
      title: pageRow.title,
      slug: pageRow.slug,
      customDomain: pageRow.customDomain,
      workspace,
    },
    components: components.map((c) => c.pageComponentId),
  };
}

/**
 * Unsubscribe subscribers whose entire component scope is about to be
 * deleted.
 *
 * Scope is modelled purely as join rows, and "no join rows" means
 * "entire page" everywhere it is read (fanout, dispatcher, dashboard).
 * The join table FK-cascades on component delete, so removing a
 * subscriber's only scoped component would silently widen them to the
 * whole page. Callers deleting page components must run this first, in
 * the same transaction: a subscriber scoped only to the components
 * being removed is unsubscribed instead of widened. Subscribers with
 * scope rows outside the deleted set keep the remainder, and genuine
 * entire-page subscribers (no scope rows at all) are untouched.
 *
 * `ctx` is optional only for the legacy v1 route, which deletes
 * components outside the service layer and writes no audit rows; when
 * present, each unsubscribe is audited like any other subscriber
 * update. Already-unsubscribed rows are left alone — they receive
 * nothing either way.
 */
export async function unsubscribeSubscribersScopedOnlyToComponents(args: {
  tx: DB;
  ctx?: ServiceContext;
  componentIds: readonly number[];
}): Promise<number> {
  const { tx, ctx } = args;
  const deletedIds = new Set(args.componentIds);
  if (deletedIds.size === 0) return 0;

  const scopeRows = await tx
    .select({
      pageSubscriberId: pageSubscriberToPageComponent.pageSubscriberId,
      pageComponentId: pageSubscriberToPageComponent.pageComponentId,
    })
    .from(pageSubscriberToPageComponent)
    .where(
      inArray(pageSubscriberToPageComponent.pageComponentId, [...deletedIds]),
    )
    .all();
  if (scopeRows.length === 0) return 0;

  const candidateIds = [...new Set(scopeRows.map((r) => r.pageSubscriberId))];
  const allScopeRows = await tx
    .select({
      pageSubscriberId: pageSubscriberToPageComponent.pageSubscriberId,
      pageComponentId: pageSubscriberToPageComponent.pageComponentId,
    })
    .from(pageSubscriberToPageComponent)
    .where(
      inArray(pageSubscriberToPageComponent.pageSubscriberId, candidateIds),
    )
    .all();

  const subscribersWithSurvivingScope = new Set(
    allScopeRows
      .filter((r) => !deletedIds.has(r.pageComponentId))
      .map((r) => r.pageSubscriberId),
  );
  const orphanedIds = candidateIds.filter(
    (subscriberId) => !subscribersWithSurvivingScope.has(subscriberId),
  );
  if (orphanedIds.length === 0) return 0;

  const existing = await tx
    .select()
    .from(pageSubscriber)
    .where(
      and(
        inArray(pageSubscriber.id, orphanedIds),
        isNull(pageSubscriber.unsubscribedAt),
      ),
    )
    .all();

  for (const row of existing) {
    const updated = await tx
      .update(pageSubscriber)
      .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
      .where(eq(pageSubscriber.id, row.id))
      .returning()
      .get();
    if (ctx) {
      const { token: _bt, ...before } = selectPageSubscriberSchema.parse(row);
      const { token: _at, ...after } = selectPageSubscriberSchema.parse(
        updated ?? row,
      );
      await emitAudit(tx, ctx, {
        action: "page_subscriber.update",
        entityType: "page_subscriber",
        entityId: row.id,
        before,
        after,
      });
    }
  }
  return existing.length;
}

/**
 * `assertSafeUrl` throws a plain `Error`, which the adapters map to an
 * internal error. Rethrow it as a `ValidationError` so the caller sees why
 * the webhook URL was rejected.
 */
export async function assertSafeWebhookUrl(url: string): Promise<void> {
  try {
    await assertSafeUrl(url);
  } catch (err) {
    throw new ValidationError(
      err instanceof Error ? err.message : "Invalid webhook URL",
      err,
    );
  }
}
