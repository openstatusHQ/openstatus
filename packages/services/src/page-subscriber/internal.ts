import {
  and,
  eq,
  exists,
  inArray,
  isNull,
  notExists,
  notInArray,
  sql,
} from "@openstatus/db";
import {
  type Workspace,
  page,
  pageComponent,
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
  dbOnlyContext,
  getReadDb,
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

/**
 * Unsubscribe active subscribers whose entire component scope is being deleted.
 * Must run inside the caller's transaction BEFORE `page_component` rows are
 * deleted (otherwise `ON DELETE CASCADE` on `page_subscriber_to_page_component`
 * wipes the join rows and makes component-scoped subscribers indistinguishable
 * from entire-page subscribers).
 */
export async function unsubscribeOrphanedComponentSubscribers(args: {
  tx: DB;
  ctx?: ServiceContext;
  componentIds: ReadonlyArray<number>;
}): Promise<void> {
  const { tx, ctx, componentIds } = args;
  const uniqueIds = Array.from(new Set(componentIds));
  if (uniqueIds.length === 0) return;

  const componentRows = await tx
    .select({ id: pageComponent.id, pageId: pageComponent.pageId })
    .from(pageComponent)
    .where(
      ctx
        ? and(
            inArray(pageComponent.id, uniqueIds),
            eq(pageComponent.workspaceId, ctx.workspace.id),
          )
        : inArray(pageComponent.id, uniqueIds),
    )
    .all();

  if (componentRows.length === 0) return;

  const scopedIds = componentRows.map((row) => row.id);
  const pageIds = Array.from(new Set(componentRows.map((row) => row.pageId)));

  const orphanedSubscribers = await tx
    .select()
    .from(pageSubscriber)
    .where(
      and(
        inArray(pageSubscriber.pageId, pageIds),
        isNull(pageSubscriber.unsubscribedAt),
        exists(
          tx
            .select({ one: sql`1` })
            .from(pageSubscriberToPageComponent)
            .where(
              and(
                eq(
                  pageSubscriberToPageComponent.pageSubscriberId,
                  pageSubscriber.id,
                ),
                inArray(
                  pageSubscriberToPageComponent.pageComponentId,
                  scopedIds,
                ),
              ),
            ),
        ),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(pageSubscriberToPageComponent)
            .where(
              and(
                eq(
                  pageSubscriberToPageComponent.pageSubscriberId,
                  pageSubscriber.id,
                ),
                notInArray(
                  pageSubscriberToPageComponent.pageComponentId,
                  scopedIds,
                ),
              ),
            ),
        ),
      ),
    )
    .all();

  if (orphanedSubscribers.length === 0) return;

  const now = new Date();
  const beforeById = new Map(orphanedSubscribers.map((row) => [row.id, row]));
  const orphanIds = orphanedSubscribers.map((row) => row.id);

  // Batch updates to stay well below SQLite/libSQL's max bind parameter limit.
  const BATCH_SIZE = 500;
  const updatedRows: (typeof pageSubscriber.$inferSelect)[] = [];
  for (let i = 0; i < orphanIds.length; i += BATCH_SIZE) {
    const batchIds = orphanIds.slice(i, i + BATCH_SIZE);
    const rows = await tx
      .update(pageSubscriber)
      .set({ unsubscribedAt: now, updatedAt: now })
      .where(
        and(
          inArray(pageSubscriber.id, batchIds),
          isNull(pageSubscriber.unsubscribedAt),
        ),
      )
      .returning()
      .all();
    updatedRows.push(...rows);
  }

  if (!ctx) return;

  for (const updated of updatedRows) {
    const existing = beforeById.get(updated.id);
    if (!existing) continue;
    const { token: _bt, ...before } =
      selectPageSubscriberSchema.parse(existing);
    const { token: _at, ...after } = selectPageSubscriberSchema.parse(updated);
    await emitAudit(tx, ctx, {
      action: "page_subscriber.update",
      entityType: "page_subscriber",
      entityId: updated.id,
      before,
      after,
      metadata: {
        reason: "component_deleted",
        removedComponentIds: uniqueIds,
      },
    });
  }
}
