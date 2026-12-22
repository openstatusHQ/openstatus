import {
  and,
  asc,
  db as defaultDb,
  eq,
  isNotNull,
  isNull,
  ne,
} from "@openstatus/db";
import {
  invitation,
  monitor,
  notification,
  page,
  user,
  usersToWorkspaces,
  workspaceDowngradeGrace,
} from "@openstatus/db/src/schema";
import { getLimits } from "@openstatus/db/src/schema/plan/utils";

import { requireScope } from "../auth";
import { type DB, type ServiceContext, withTransaction } from "../context";
import { deleteInvitation } from "../invitation";
import { removeMemberInWorkspace } from "../member/internal";
import { bulkUpdateMonitors, countActiveMonitors } from "../monitor";
import { deleteNotification } from "../notification";
import {
  deletePage,
  updatePageCustomDomain,
  updatePageLocales,
  updatePageSenderDomain,
  updatePagePasswordProtection,
  updatePageTimezone,
} from "../page";
import { disableSso } from "../sso";
import { DowngradeWorkspaceInput } from "./schemas";
import { updateWorkspacePlan } from "./update";

export type DowngradeTrim = {
  monitorsDeactivated: number;
  /** Titles of hard-deleted pages — the one irreversible loss. */
  pagesDeleted: string[];
  keptPageTitle: string | null;
  notificationsDeleted: number;
  invitationsDeleted: number;
  /** Every removed non-owner member, with or without an email on file. */
  membersRemovedCount: number;
  /** Emails of the removed members that can be notified. */
  membersRemoved: string[];
};

/**
 * Drops to free and trims at once, with no way back; a subscription that ends
 * goes through `startDowngradeGrace`. Release `customDomains` and
 * `senderDomainResendIds` after commit.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- every change goes through an audited verb; the grace row is bookkeeping
export async function downgradeWorkspaceToFree(args: {
  ctx: ServiceContext;
  input?: DowngradeWorkspaceInput;
}): Promise<{
  customDomains: string[];
  senderDomainResendIds: string[];
  ssoDisabled: boolean;
  trimmed: DowngradeTrim;
}> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  const input = DowngradeWorkspaceInput.parse(args.input ?? {});
  const reason = input.reason ?? "subscription_deleted";

  return withTransaction(ctx, async (tx) => {
    const { ssoDisabled } = await switchToFreePlan({ tx, ctx, reason });
    await tx
      .delete(workspaceDowngradeGrace)
      .where(eq(workspaceDowngradeGrace.workspaceId, ctx.workspace.id));
    const senderDomainResendIds = await clearSenderDomains({ tx, ctx });
    const { customDomains, trimmed } = await trimToFreePlan({ tx, ctx });
    return { customDomains, senderDomainResendIds, ssoDisabled, trimmed };
  });
}

/**
 * Free has no sender domains. Returns the Resend ids to remove after commit;
 * a later subscription does not bring them back.
 */
export async function clearSenderDomains(args: {
  tx: DB;
  ctx: ServiceContext;
}): Promise<string[]> {
  const { tx, ctx } = args;
  const pages = await tx
    .select({ id: page.id, resendId: page.senderDomainResendId })
    .from(page)
    .where(
      and(eq(page.workspaceId, ctx.workspace.id), isNotNull(page.senderDomain)),
    )
    .all();
  for (const p of pages) {
    await updatePageSenderDomain({
      ctx: { ...ctx, db: tx },
      input: { id: p.id, senderDomain: "", resendId: null, status: null },
    });
  }
  return pages.map((p) => p.resendId).filter((id): id is string => !!id);
}

/** The plan flip itself: billing columns, free limits and SSO off. */
export async function switchToFreePlan(args: {
  tx: DB;
  ctx: ServiceContext;
  reason: string;
}): Promise<{ ssoDisabled: boolean }> {
  const { tx, ctx, reason } = args;
  const txCtx: ServiceContext = { ...ctx, db: tx };

  // `trialEndsAt` means "the trial in effect ends at", not trial history:
  // the dashboard derives "is trialing" from it, so a cancelled trial must
  // clear it or a free workspace keeps showing trial banners until the date
  // passes. History lives in the audit row and the Stripe customer metadata.
  await updateWorkspacePlan({
    ctx: txCtx,
    input: {
      plan: "free",
      subscriptionId: null,
      paidUntil: null,
      endsAt: null,
      trialEndsAt: null,
      limits: getLimits("free"),
      reason,
    },
  });

  // Must happen here, not via the WorkOS webhook: JIT provisioning would
  // otherwise keep adding members the free plan cannot hold.
  const ssoDisabled = ctx.workspace.ssoEnabled;
  if (ssoDisabled) {
    await disableSso({ ctx: txCtx, input: { reason } });
  }
  return { ssoDisabled };
}

/** Pause every active monitor but the oldest; returns the paused ids. */
export async function pauseMonitorsBeyondFree(args: {
  tx: DB;
  ctx: ServiceContext;
}): Promise<number[]> {
  const { tx, ctx } = args;
  const activeMonitors = await tx
    .select({ id: monitor.id })
    .from(monitor)
    .where(
      and(
        eq(monitor.workspaceId, ctx.workspace.id),
        eq(monitor.active, true),
        isNull(monitor.deletedAt),
      ),
    )
    .orderBy(asc(monitor.createdAt));

  const ids = activeMonitors.slice(1).map((m) => m.id);
  if (ids.length > 0) {
    await bulkUpdateMonitors({
      ctx: { ...ctx, db: tx },
      input: { ids, active: false },
    });
  }
  return ids;
}

/**
 * Deletes what free cannot hold, keeping the oldest monitor and page and one
 * channel, email first. Goes through the entity verbs for audit and events.
 */
export async function trimToFreePlan(args: {
  tx: DB;
  ctx: ServiceContext;
}): Promise<{ customDomains: string[]; trimmed: DowngradeTrim }> {
  const { tx, ctx } = args;
  const txCtx: ServiceContext = { ...ctx, db: tx };
  const workspaceId = ctx.workspace.id;

  const pausedMonitorIds = await pauseMonitorsBeyondFree({ tx, ctx });

  const statusPages = await tx
    .select({
      id: page.id,
      title: page.title,
      customDomain: page.customDomain,
      accessType: page.accessType,
      defaultTimezone: page.defaultTimezone,
      defaultLocale: page.defaultLocale,
      locales: page.locales,
    })
    .from(page)
    .where(eq(page.workspaceId, workspaceId))
    .orderBy(asc(page.createdAt));

  const customDomains = [
    ...new Set(
      statusPages
        .map((p) => p.customDomain)
        .filter((domain): domain is string => !!domain && domain !== ""),
    ),
  ];

  for (const p of statusPages.slice(1)) {
    await deletePage({ ctx: txCtx, input: { id: p.id } });
  }

  const keptPage = statusPages[0];
  if (keptPage) {
    await updatePageCustomDomain({
      ctx: txCtx,
      input: { id: keptPage.id, customDomain: "" },
    });
    // A private page stays private: its owner meant it not to be public. A
    // public one gets the free default back, as `no-index` is paid-only.
    if (!keptPage.accessType || keptPage.accessType === "public") {
      await updatePagePasswordProtection({
        ctx: txCtx,
        input: {
          id: keptPage.id,
          accessType: "public",
          password: null,
          authEmailDomains: null,
          allowIndex: true,
        },
      });
    }
    if (keptPage.defaultTimezone !== "UTC") {
      await updatePageTimezone({
        ctx: txCtx,
        input: { id: keptPage.id, defaultTimezone: "UTC" },
      });
    }
    if (keptPage.defaultLocale !== "en" || keptPage.locales !== null) {
      await updatePageLocales({
        ctx: txCtx,
        input: { id: keptPage.id, defaultLocale: "en", locales: null },
      });
    }
  }

  const notifications = await tx
    .select({ id: notification.id, provider: notification.provider })
    .from(notification)
    .where(eq(notification.workspaceId, workspaceId))
    .orderBy(asc(notification.createdAt));

  const keepNotification =
    notifications.find((n) => n.provider === "email") ?? notifications[0];

  for (const n of notifications) {
    if (n.id === keepNotification?.id) continue;
    await deleteNotification({ ctx: txCtx, input: { id: n.id } });
  }

  const nonOwnerMembers = await tx
    .select({ userId: usersToWorkspaces.userId, email: user.email })
    .from(usersToWorkspaces)
    .innerJoin(user, eq(user.id, usersToWorkspaces.userId))
    .where(
      and(
        eq(usersToWorkspaces.workspaceId, workspaceId),
        ne(usersToWorkspaces.role, "owner"),
      ),
    );

  for (const m of nonOwnerMembers) {
    await removeMemberInWorkspace({ tx, ctx: txCtx, userId: m.userId });
  }

  const pendingInvitations = await tx
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(invitation.workspaceId, workspaceId),
        isNull(invitation.acceptedAt),
      ),
    );

  for (const inv of pendingInvitations) {
    await deleteInvitation({ ctx: txCtx, input: { id: inv.id } });
  }

  return {
    customDomains,
    trimmed: {
      monitorsDeactivated: pausedMonitorIds.length,
      pagesDeleted: statusPages.slice(1).map((p) => p.title),
      keptPageTitle: keptPage?.title ?? null,
      notificationsDeleted: notifications.filter(
        (n) => n.id !== keepNotification?.id,
      ).length,
      invitationsDeleted: pendingInvitations.length,
      membersRemovedCount: nonOwnerMembers.length,
      membersRemoved: nonOwnerMembers
        .map((m) => m.email)
        .filter((email): email is string => !!email && email.trim() !== ""),
    },
  };
}

export type DowngradePreview = DowngradeTrim & {
  customDomains: string[];
  ssoEnabled: boolean;
};

/** What `trimToFreePlan` would trim right now. Read-only. */
export async function previewWorkspaceDowngrade(args: {
  ctx: ServiceContext;
}): Promise<DowngradePreview> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  const db = ctx.db ?? defaultDb;
  const workspaceId = ctx.workspace.id;

  const activeMonitors = await countActiveMonitors({ workspaceId, db });
  const pages = await db
    .select({
      title: page.title,
      customDomain: page.customDomain,
    })
    .from(page)
    .where(eq(page.workspaceId, workspaceId))
    .orderBy(asc(page.createdAt));
  const notifications = await db.$count(
    notification,
    eq(notification.workspaceId, workspaceId),
  );
  const invitations = await db.$count(
    invitation,
    and(eq(invitation.workspaceId, workspaceId), isNull(invitation.acceptedAt)),
  );
  const members = await db
    .select({ email: user.email })
    .from(usersToWorkspaces)
    .innerJoin(user, eq(user.id, usersToWorkspaces.userId))
    .where(
      and(
        eq(usersToWorkspaces.workspaceId, workspaceId),
        ne(usersToWorkspaces.role, "owner"),
      ),
    );

  return {
    monitorsDeactivated: Math.max(0, activeMonitors - 1),
    pagesDeleted: pages.slice(1).map((p) => p.title),
    keptPageTitle: pages[0]?.title ?? null,
    notificationsDeleted: Math.max(0, notifications - 1),
    invitationsDeleted: invitations,
    membersRemovedCount: members.length,
    membersRemoved: members
      .map((m) => m.email)
      .filter((email): email is string => !!email && email.trim() !== ""),
    customDomains: [
      ...new Set(
        pages
          .map((p) => p.customDomain)
          .filter((domain): domain is string => !!domain && domain !== ""),
      ),
    ],
    ssoEnabled: ctx.workspace.ssoEnabled,
  };
}
