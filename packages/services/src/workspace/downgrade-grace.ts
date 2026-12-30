import {
  and,
  asc,
  db as defaultDb,
  eq,
  inArray,
  isNull,
  lte,
  ne,
} from "@openstatus/db";
import {
  type DowngradeGraceConfig,
  downgradeGraceConfigSchema,
  monitor,
  page,
  workspaceDowngradeGrace,
} from "@openstatus/db/src/schema";
import { getLimits } from "@openstatus/db/src/schema/plan/utils";
import { enqueue } from "@openstatus/outbox";

import { deepEqual } from "../audit/emit";
import { requireScope } from "../auth";
import {
  type DB,
  type ServiceContext,
  dbOnlyContext,
  withTransaction,
} from "../context";
import { ConflictError, NotFoundError } from "../errors";
import { bulkUpdateMonitors, countActiveMonitors } from "../monitor";
import {
  assertCustomDomainAvailable,
  getPageCustomDomain,
  updatePageCustomDomain,
} from "../page";
import { setSsoEnabled } from "../sso/internal";
import type { Workspace } from "../types";
import {
  type DowngradePreview,
  type DowngradeTrim,
  pauseMonitorsBeyondFree,
  previewWorkspaceDowngrade,
  switchToFreePlan,
  trimToFreePlan,
} from "./downgrade";
import {
  domainReconnect,
  domainReconnectDedupKey,
  pageDomainSubjectKey,
} from "./kinds";
import { getWorkspace } from "./list";
import {
  DowngradeWorkspaceInput,
  ReconnectCustomDomainInput,
  RestoreDowngradedWorkspaceInput,
  TrimExpiredDowngradeInput,
} from "./schemas";
import { systemContext } from "./system-context";
import { getTrialDaysLeft } from "./trial";
import { updateWorkspacePlan } from "./update";

const DAY_MS = 86_400_000;

/** How long a workspace that lost its plan keeps what free cannot hold. */
export const DOWNGRADE_GRACE_DAYS = 14;

/** Slack for a payment made at the last minute whose webhook is still retried. */
const TRIM_MARGIN_MS = DAY_MS;

/** When a workspace whose plan ends at `endsAt` is trimmed for good. */
export function downgradeTrimAt(endsAt: Date): Date {
  // whole seconds, as the column stores it
  const ms = endsAt.getTime() + DOWNGRADE_GRACE_DAYS * DAY_MS;
  return new Date(Math.floor(ms / 1000) * 1000);
}

/**
 * Moves to free and switches paid features off, but deletes nothing until
 * `trimAt`. Access rules stay: a private page must not turn public because a
 * card failed. Release `preview.customDomains` after commit; null when `ctx` is
 * stale because another run or a new subscription came first.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- every change goes through an audited verb; the grace row is bookkeeping
export async function startDowngradeGrace(args: {
  ctx: ServiceContext;
  input?: DowngradeWorkspaceInput;
}): Promise<{ preview: DowngradePreview; trimAt: Date } | null> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  const input = DowngradeWorkspaceInput.parse(args.input ?? {});
  const reason = input.reason ?? "subscription_deleted";

  return withTransaction(ctx, async (tx) => {
    const txCtx: ServiceContext = { ...ctx, db: tx };
    // A second run would find everything off and overwrite the record with that.
    const current = await getWorkspace({ ctx: txCtx });
    if (
      current.plan !== ctx.workspace.plan ||
      current.subscriptionId !== ctx.workspace.subscriptionId
    ) {
      return null;
    }
    const preview = await previewWorkspaceDowngrade({
      ctx: { ...txCtx, workspace: current },
    });

    const { ssoDisabled } = await switchToFreePlan({
      tx,
      ctx: { ...ctx, workspace: current },
      reason,
    });
    const pausedMonitorIds = await pauseMonitorsBeyondFree({ tx, ctx });

    const pagesWithDomain = await tx
      .select({ pageId: page.id, domain: page.customDomain })
      .from(page)
      .where(
        and(eq(page.workspaceId, ctx.workspace.id), ne(page.customDomain, "")),
      )
      .all();
    // Cleared, not just released on Vercel: links to the page are built from
    // this column, and its slug URL is the one that still works.
    for (const { pageId } of pagesWithDomain) {
      await updatePageCustomDomain({
        ctx: txCtx,
        input: { id: pageId, customDomain: "" },
      });
    }

    const trimAt = downgradeTrimAt(new Date());
    const config: DowngradeGraceConfig = {
      previousPlan: ctx.workspace.plan,
      pausedMonitorIds,
      customDomains: pagesWithDomain,
      ssoEnabled: ssoDisabled,
      limits: current.limits,
    };
    await tx
      .insert(workspaceDowngradeGrace)
      .values({ workspaceId: ctx.workspace.id, trimAt, config })
      .onConflictDoUpdate({
        target: workspaceDowngradeGrace.workspaceId,
        set: { trimAt, config },
      });

    return { preview, trimAt };
  });
}

export type DowngradeRestore = {
  /** Carries the new plan's limits, which the caller's copy does not. */
  workspace: Workspace;
  monitorsResumed: number;
  /** Paused by the downgrade, but more than the new plan holds. */
  monitorsLeftPaused: number;
  /** Queued as `domainReconnect` rows, which `reconnectCustomDomain` delivers. */
  customDomains: { pageId: number; domain: string }[];
  /** The new plan has no custom domains. */
  customDomainsSkipped: string[];
  ssoRestored: boolean;
  /** SSO was on, but the new plan does not include it. */
  ssoSkipped: boolean;
};

/**
 * Undoes `startDowngradeGrace` as far as it is untouched since and fits the new
 * plan; null when there is nothing to undo. Call after `updateWorkspacePlan`.
 * `restoreLimits` is for a custom deal, whose subscription implies none.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- every change goes through an audited verb; the grace row is bookkeeping
export async function restoreDowngradedWorkspace(args: {
  ctx: ServiceContext;
  input?: RestoreDowngradedWorkspaceInput;
}): Promise<DowngradeRestore | null> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  const input = RestoreDowngradedWorkspaceInput.parse(args.input ?? {});
  const workspaceId = ctx.workspace.id;

  // Runs on every subscription update, so look before taking a write lock.
  const pending = await (ctx.db ?? defaultDb)
    .select({ workspaceId: workspaceDowngradeGrace.workspaceId })
    .from(workspaceDowngradeGrace)
    .where(eq(workspaceDowngradeGrace.workspaceId, workspaceId))
    .get();
  if (!pending) return null;

  return withTransaction(ctx, async (tx) => {
    const grace = await consumeGrace(tx, workspaceId);
    if (!grace) return null;
    const recorded = downgradeGraceConfigSchema.parse(grace.config);

    let current = await getWorkspace({ ctx: { ...ctx, db: tx } });
    // Limits already raised by hand belong to the new deal.
    const untouched = deepEqual(current.limits, getLimits("free"));
    if (input.restoreLimits && recorded.limits && untouched) {
      const { plan, subscriptionId, paidUntil, endsAt } = current;
      await updateWorkspacePlan({
        ctx: { ...ctx, db: tx },
        input: {
          plan,
          subscriptionId,
          paidUntil,
          endsAt,
          limits: recorded.limits,
          reason: "resubscribed",
        },
      });
      current = { ...current, limits: recorded.limits };
    }
    const { limits } = current;
    const txCtx: ServiceContext = { ...ctx, workspace: current, db: tx };

    const { paused, domains } = await stillSwitchedOff(
      tx,
      workspaceId,
      recorded,
    );
    const active = await countActiveMonitors({ workspaceId, db: tx });
    const resume = paused.slice(0, Math.max(0, limits.monitors - active));
    if (resume.length > 0) {
      await bulkUpdateMonitors({
        ctx: txCtx,
        input: { ids: resume.map((m) => m.id), active: true },
      });
    }

    const ssoRestored =
      recorded.ssoEnabled &&
      limits.sso &&
      !current.ssoEnabled &&
      !!current.workosOrganizationId;
    if (ssoRestored) {
      await setSsoEnabled({
        tx,
        ctx,
        enabled: true,
        reason: "resubscribed",
      });
    }

    // Vercel is not part of this transaction, so the reconnect is a row that
    // commits with the consumed grace record and is retried until it works.
    const reconnect = limits["custom-domain"] ? domains : [];
    await enqueue(
      tx,
      domainReconnect,
      reconnect.map(({ pageId, domain }) => ({
        dedupKey: domainReconnectDedupKey(pageId, grace.trimAt),
        subjectKey: pageDomainSubjectKey(pageId),
        workspaceId,
        payload: { pageId, domain },
      })),
    );

    return {
      workspace: current,
      monitorsResumed: resume.length,
      monitorsLeftPaused: paused.length - resume.length,
      customDomains: reconnect,
      customDomainsSkipped: limits["custom-domain"]
        ? []
        : domains.map((d) => d.domain),
      ssoRestored,
      ssoSkipped: recorded.ssoEnabled && !limits.sso,
    };
  });
}

export type DomainReconnectResult =
  | { status: "reconnected" }
  | {
      status: "skipped";
      reason:
        | "workspace_gone"
        | "page_gone"
        | "plan_without_custom_domains"
        | "page_has_domain"
        | "domain_taken";
    };

/**
 * Delivers one `domainReconnect` row: gives a page the custom domain a
 * downgrade cleared. `attach` adds the domain at the hosting provider and
 * throws when it could not, which leaves the page untouched for the retry.
 * Skips what changed since the restore: the owner set a domain, the plan went
 * again, or another page took the domain while it was released.
 */
export async function reconnectCustomDomain(args: {
  input: ReconnectCustomDomainInput;
  attach: (domain: string) => Promise<void>;
  db?: DB;
}): Promise<DomainReconnectResult> {
  const { workspaceId, pageId, domain } = ReconnectCustomDomainInput.parse(
    args.input,
  );
  const skipped = (
    reason: Extract<DomainReconnectResult, { status: "skipped" }>["reason"],
  ) => ({ status: "skipped" as const, reason });

  let ctx: ServiceContext;
  try {
    ctx = {
      ...(await systemContext(workspaceId, "domain-reconnect", {
        db: args.db,
      })),
      db: args.db,
    };
  } catch (error) {
    if (error instanceof NotFoundError) return skipped("workspace_gone");
    throw error;
  }
  if (!ctx.workspace.limits["custom-domain"]) {
    return skipped("plan_without_custom_domains");
  }

  try {
    const current = await getPageCustomDomain({ ctx, input: { id: pageId } });
    if (current !== "") return skipped("page_has_domain");
    await assertCustomDomainAvailable({
      tx: args.db,
      customDomain: domain,
      excludePageId: pageId,
    });
  } catch (error) {
    if (error instanceof NotFoundError) return skipped("page_gone");
    if (error instanceof ConflictError) return skipped("domain_taken");
    throw error;
  }

  await args.attach(domain);
  await updatePageCustomDomain({
    ctx,
    input: { id: pageId, customDomain: domain },
  });
  return { status: "reconnected" };
}

/** What of the record still stands: the owner may have changed it since. */
async function stillSwitchedOff(
  db: DB,
  workspaceId: number,
  recorded: DowngradeGraceConfig,
) {
  const paused = await db
    .select({ id: monitor.id })
    .from(monitor)
    .where(
      and(
        inArray(monitor.id, recorded.pausedMonitorIds),
        eq(monitor.workspaceId, workspaceId),
        eq(monitor.active, false),
        isNull(monitor.deletedAt),
      ),
    )
    .orderBy(asc(monitor.createdAt))
    .all();
  const withoutDomain = await db
    .select({ id: page.id })
    .from(page)
    .where(and(eq(page.workspaceId, workspaceId), eq(page.customDomain, "")))
    .all();
  const domains = recorded.customDomains.filter((d) =>
    withoutDomain.some((p) => p.id === d.pageId),
  );
  return { paused, domains };
}

export type DowngradeGrace = {
  trimAt: Date;
  daysLeft: number;
  switchedOff: { monitors: number; customDomains: string[]; sso: boolean };
  deletedLater: {
    pages: string[];
    members: number;
    invitations: number;
    notifications: number;
  };
};

/**
 * What a free workspace can still get back, and what it loses otherwise. Null
 * outside a grace period, and when the downgrade took and will take nothing.
 */
export async function getDowngradeGrace(args: {
  ctx: ServiceContext;
}): Promise<DowngradeGrace | null> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  if (ctx.workspace.plan !== "free") return null;
  const db = ctx.db ?? defaultDb;
  const workspaceId = ctx.workspace.id;

  const grace = await db
    .select()
    .from(workspaceDowngradeGrace)
    .where(eq(workspaceDowngradeGrace.workspaceId, workspaceId))
    .get();
  const daysLeft = getTrialDaysLeft(grace?.trimAt);
  if (!grace || daysLeft === null) return null;

  // The dashboard shell reads this: a bad record must not take it down.
  const recorded = downgradeGraceConfigSchema.safeParse(grace.config).data;
  if (!recorded) return null;

  const { paused, domains } = await stillSwitchedOff(db, workspaceId, recorded);
  const preview = await previewWorkspaceDowngrade({ ctx });

  const nothing =
    paused.length === 0 &&
    domains.length === 0 &&
    !recorded.ssoEnabled &&
    preview.pagesDeleted.length === 0 &&
    preview.membersRemovedCount === 0 &&
    preview.invitationsDeleted === 0 &&
    preview.notificationsDeleted === 0;
  if (nothing) return null;

  return {
    trimAt: grace.trimAt,
    daysLeft,
    switchedOff: {
      monitors: paused.length,
      customDomains: domains.map((d) => d.domain),
      sso: recorded.ssoEnabled,
    },
    deletedLater: {
      pages: preview.pagesDeleted,
      members: preview.membersRemovedCount,
      invitations: preview.invitationsDeleted,
      notifications: preview.notificationsDeleted,
    },
  };
}

function trimmableBefore(now = new Date()): Date {
  return new Date(now.getTime() - TRIM_MARGIN_MS);
}

/** Workspaces due for the trim, oldest first. */
export async function listExpiredDowngradeGraces(
  opts: { now?: Date; db?: DB } = {},
): Promise<number[]> {
  const rows = await (opts.db ?? defaultDb)
    .select({ workspaceId: workspaceDowngradeGrace.workspaceId })
    .from(workspaceDowngradeGrace)
    .where(lte(workspaceDowngradeGrace.trimAt, trimmableBefore(opts.now)))
    .orderBy(asc(workspaceDowngradeGrace.trimAt))
    .all();
  return rows.map((r) => r.workspaceId);
}

/**
 * The grace period ran out: trim the workspace to what free holds, for good.
 * Returns null when another run already did, or the workspace pays again.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- every change goes through an audited verb; the grace row is bookkeeping
export async function trimExpiredDowngrade(args: {
  input: TrimExpiredDowngradeInput;
  db?: DB;
}): Promise<{
  workspace: Workspace;
  previousPlan: string;
  trimAt: Date;
  trimmed: DowngradeTrim;
} | null> {
  const input = TrimExpiredDowngradeInput.parse(args.input);

  return withTransaction(dbOnlyContext(args.db), async (tx) => {
    const ctx = await systemContext(
      input.workspaceId,
      "downgrade-grace-expired",
      { db: tx },
    );
    // Paying again, but the restore has not run yet (Stripe is retrying it):
    // leave the row, it is what the restore reads.
    const { plan, subscriptionId } = ctx.workspace;
    if (plan !== "free" || subscriptionId) return null;

    const grace = await consumeGrace(
      tx,
      input.workspaceId,
      trimmableBefore(input.now),
    );
    if (!grace) return null;

    const { trimmed } = await trimToFreePlan({ tx, ctx });
    return {
      workspace: ctx.workspace,
      previousPlan:
        downgradeGraceConfigSchema.safeParse(grace.config).data?.previousPlan ??
        "paid",
      trimAt: grace.trimAt,
      trimmed,
    };
  });
}

/** The owner is leaving for good: trim now. False outside a grace period. */
export async function endDowngradeGrace(args: {
  tx: DB;
  ctx: ServiceContext;
}): Promise<boolean> {
  const grace = await consumeGrace(args.tx, args.ctx.workspace.id);
  if (!grace) return false;
  await trimToFreePlan(args);
  return true;
}

// The delete is the claim: of two concurrent callers only one gets the row.
async function consumeGrace(tx: DB, workspaceId: number, expiredAt?: Date) {
  return tx
    .delete(workspaceDowngradeGrace)
    .where(
      and(
        eq(workspaceDowngradeGrace.workspaceId, workspaceId),
        expiredAt ? lte(workspaceDowngradeGrace.trimAt, expiredAt) : undefined,
      ),
    )
    .returning()
    .get();
}
