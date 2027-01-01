import { and, eq, ne } from "@openstatus/db";
import {
  invitation,
  monitor,
  notification,
  page,
  selectWorkspaceSchema,
  user,
  usersToWorkspaces,
  workspace,
  workspaceDowngradeGrace,
} from "@openstatus/db/src/schema";
import { getLimits } from "@openstatus/db/src/schema/plan/utils";
import { describe, expect, test } from "vitest";

import { withTestTransaction } from "../../../test/helpers";
import type { DrizzleTx, ServiceContext } from "../../context";
import { updatePagePasswordProtection } from "../../page";
import { deleteAccount } from "../../user";
import {
  DOWNGRADE_GRACE_DAYS,
  findCustomDomainClaim,
  getDowngradeGrace,
  listExpiredDowngradeGraces,
  restoreDowngradedWorkspace,
  startDowngradeGrace,
  trimExpiredDowngrade,
  updateWorkspacePlan,
} from "../index.ts";

const DAY = 86_400_000;
const afterGrace = () =>
  new Date(Date.now() + (DOWNGRADE_GRACE_DAYS + 1) * DAY);

async function seed(tx: DrizzleTx, monitors = 3) {
  const row = await tx
    .insert(workspace)
    .values({
      slug: "svc-grace-test",
      name: "Grace Test",
      plan: "team",
      subscriptionId: "sub_svc_grace",
      limits: JSON.stringify({ ...getLimits("team"), sso: true }),
      workosOrganizationId: "org_svc_grace",
      ssoEnabled: true,
    })
    .returning()
    .get();
  const ws = selectWorkspaceSchema.parse(row);

  await tx.insert(user).values([
    { id: 910_001, tenantId: "svc-grace-owner" },
    { id: 910_002, tenantId: "svc-grace-member", email: "m@example.test" },
  ]);
  await tx.insert(usersToWorkspaces).values([
    { workspaceId: ws.id, userId: 910_001, role: "owner" },
    { workspaceId: ws.id, userId: 910_002, role: "member" },
  ]);
  const monitorIds: number[] = [];
  for (let i = 0; i < monitors; i++) {
    const m = await tx
      .insert(monitor)
      .values({
        workspaceId: ws.id,
        url: `https://${i}.example.com`,
        active: true,
        createdAt: new Date(Date.UTC(2020, 0, i + 1)),
      })
      .returning()
      .get();
    monitorIds.push(m.id);
  }
  // off before the downgrade: a restore must not switch it on
  const alreadyOff = await tx
    .insert(monitor)
    .values({ workspaceId: ws.id, url: "https://off.example.com" })
    .returning()
    .get();
  const pages = await tx
    .insert(page)
    .values([
      {
        workspaceId: ws.id,
        title: "Private",
        description: "",
        slug: "svc-grace-private",
        customDomain: "private.grace.test",
        accessType: "password",
        password: "hunter2",
        allowIndex: false,
        createdAt: new Date(Date.UTC(2020, 0, 1)),
      },
      {
        workspaceId: ws.id,
        title: "Second",
        description: "",
        slug: "svc-grace-second",
        customDomain: "second.grace.test",
        createdAt: new Date(Date.UTC(2021, 0, 1)),
      },
    ])
    .returning()
    .all();
  await tx.insert(notification).values([
    { workspaceId: ws.id, name: "email", provider: "email", data: "{}" },
    { workspaceId: ws.id, name: "discord", provider: "discord", data: "{}" },
  ]);
  await tx.insert(invitation).values({
    workspaceId: ws.id,
    email: "pending@example.test",
    token: "svc-grace-pending",
    expiresAt: new Date(Date.UTC(2030, 0, 1)),
  });

  const ctx: ServiceContext = {
    workspace: ws,
    actor: { type: "system", job: "stripe-subscription-deleted" },
    db: tx,
  };
  return { ws, ctx, monitorIds, alreadyOff, pages };
}

async function state(tx: DrizzleTx, workspaceId: number) {
  const [ws, monitors, pages, channels, members, invitations, grace] = [
    await tx
      .select()
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .get(),
    await tx.select().from(monitor).where(eq(monitor.workspaceId, workspaceId)),
    await tx.select().from(page).where(eq(page.workspaceId, workspaceId)),
    await tx
      .select()
      .from(notification)
      .where(eq(notification.workspaceId, workspaceId)),
    await tx
      .select()
      .from(usersToWorkspaces)
      .where(eq(usersToWorkspaces.workspaceId, workspaceId)),
    await tx
      .select()
      .from(invitation)
      .where(eq(invitation.workspaceId, workspaceId)),
    await tx
      .select()
      .from(workspaceDowngradeGrace)
      .where(eq(workspaceDowngradeGrace.workspaceId, workspaceId))
      .get(),
  ];
  return {
    ws,
    active: monitors.filter((m) => m.active).map((m) => m.id),
    pages,
    channels: channels.length,
    members: members.length,
    invitations: invitations.length,
    grace,
  };
}

async function resubscribe(
  ctx: ServiceContext,
  limits = { ...getLimits("team"), sso: true },
) {
  await updateWorkspacePlan({
    ctx,
    input: {
      plan: "team",
      subscriptionId: "sub_svc_grace_2",
      paidUntil: null,
      endsAt: null,
      limits,
    },
  });
}

describe("startDowngradeGrace", () => {
  test("switches paid features off, deletes nothing and keeps a private page private", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const { preview } = await startDowngradeGrace({ ctx: s.ctx });

      const after = await state(tx, s.ws.id);
      expect(after.ws?.plan).toBe("free");
      expect(after.ws?.subscriptionId).toBeNull();
      expect(after.ws?.ssoEnabled).toBe(false);
      expect(after.active).toEqual([s.monitorIds[0]]);
      expect(after.pages.map((p) => p.customDomain)).toEqual(["", ""]);
      expect(after.pages[0]).toMatchObject({
        accessType: "password",
        password: "hunter2",
        allowIndex: false,
      });
      expect(after.channels).toBe(2);
      expect(after.members).toBe(2);
      expect(after.invitations).toBe(1);
      expect(after.grace?.config).toEqual({
        previousPlan: "team",
        pausedMonitorIds: s.monitorIds.slice(1),
        customDomains: [
          { pageId: s.pages[0].id, domain: "private.grace.test" },
          { pageId: s.pages[1].id, domain: "second.grace.test" },
        ],
        ssoEnabled: true,
        limits: s.ws.limits,
      });

      expect(preview).toMatchObject({
        monitorsDeactivated: 2,
        pagesDeleted: ["Second"],
        customDomains: ["private.grace.test", "second.grace.test"],
        ssoEnabled: true,
      });
    });
  });
});

describe("startDowngradeGrace with a stale context", () => {
  test("turns off SSO that was enabled since", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({
        ctx: { ...s.ctx, workspace: { ...s.ws, ssoEnabled: false } },
      });
      const after = await state(tx, s.ws.id);
      expect(after.ws?.ssoEnabled).toBe(false);
      expect(after.grace?.config).toMatchObject({ ssoEnabled: true });
    });
  });

  test("a second run keeps the record of the first", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const first = await state(tx, s.ws.id);

      expect(await startDowngradeGrace({ ctx: s.ctx })).toBeNull();
      expect((await state(tx, s.ws.id)).grace).toEqual(first.grace);
    });
  });

  test("leaves a workspace that subscribed again alone", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await resubscribe(s.ctx);

      expect(await startDowngradeGrace({ ctx: s.ctx })).toBeNull();
      const after = await state(tx, s.ws.id);
      expect(after.ws?.plan).toBe("team");
      expect(after.grace).toBeUndefined();
    });
  });
});

describe("findCustomDomainClaim", () => {
  test("the claim moves from the page to the grace record and back", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const [first] = s.pages;
      const claim = (domain: string, excludePageId?: number) =>
        findCustomDomainClaim({ domain, excludePageId, db: tx });
      const onPage = { pageId: first.id, graceWorkspaceId: null };

      expect(await claim("PRIVATE.grace.test")).toEqual(onPage);
      expect(await claim("private.grace.test", first.id)).toBeNull();
      expect(await claim("grace.test")).toBeNull();

      await startDowngradeGrace({ ctx: s.ctx });
      expect(await claim("PRIVATE.grace.test")).toEqual({
        pageId: null,
        graceWorkspaceId: s.ws.id,
      });
      // held for the workspace, whichever page asks
      expect(await claim("private.grace.test", first.id)).not.toBeNull();

      await resubscribe(s.ctx);
      await restoreDowngradedWorkspace({ ctx: s.ctx });
      expect(await claim("private.grace.test")).toEqual(onPage);
    });
  });
});

describe("restoreDowngradedWorkspace", () => {
  test("undoes the downgrade once, and leaves what was already off", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      await resubscribe(s.ctx);

      const restored = await restoreDowngradedWorkspace({ ctx: s.ctx });
      expect(restored).toMatchObject({
        monitorsResumed: 2,
        monitorsLeftPaused: 0,
        customDomains: [
          { pageId: s.pages[0].id, domain: "private.grace.test" },
          { pageId: s.pages[1].id, domain: "second.grace.test" },
        ],
        ssoRestored: true,
        ssoSkipped: false,
      });

      const after = await state(tx, s.ws.id);
      expect(after.active).toEqual(s.monitorIds);
      expect(after.active).not.toContain(s.alreadyOff.id);
      expect(after.ws?.ssoEnabled).toBe(true);
      expect(after.grace).toBeUndefined();
      expect(after.pages.map((p) => p.customDomain)).toEqual([
        "private.grace.test",
        "second.grace.test",
      ]);
      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toBeNull();
    });
  });

  test("a domain another page took in the meantime stays off, the rest come back", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const other = await tx
        .insert(workspace)
        .values({ slug: "svc-grace-other", name: "Other" })
        .returning()
        .get();
      await tx.insert(page).values({
        workspaceId: other.id,
        title: "Taker",
        description: "",
        slug: "svc-grace-taker",
        customDomain: "Private.Grace.Test",
      });
      await resubscribe(s.ctx);

      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        customDomains: [{ pageId: s.pages[1].id, domain: "second.grace.test" }],
        customDomainsTaken: ["private.grace.test"],
        customDomainsInvalid: [],
        monitorsResumed: 2,
      });
      const pages = await tx
        .select()
        .from(page)
        .where(eq(page.workspaceId, s.ws.id))
        .orderBy(page.createdAt);
      expect(pages.map((p) => p.customDomain)).toEqual([
        "",
        "second.grace.test",
      ]);
    });
  });

  test("a recorded domain a page may not hold stays off, the rest come back", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      // what an import writes: never validated like a save in the dashboard
      await tx
        .update(page)
        .set({ customDomain: "www.grace.test" })
        .where(eq(page.id, s.pages[0].id));
      await startDowngradeGrace({ ctx: s.ctx });
      await resubscribe(s.ctx);

      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        customDomains: [{ pageId: s.pages[1].id, domain: "second.grace.test" }],
        customDomainsTaken: [],
        customDomainsInvalid: ["www.grace.test"],
        monitorsResumed: 2,
        ssoRestored: true,
      });
      const after = await state(tx, s.ws.id);
      expect(after.active).toEqual(s.monitorIds);
      expect(after.grace).toBeUndefined();
    });
  });

  test("a custom deal gets its hand-set limits back", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      // what a subscription with custom prices does: the free limits stay
      await resubscribe(s.ctx, getLimits("free"));

      expect(
        await restoreDowngradedWorkspace({
          ctx: s.ctx,
          input: { restoreLimits: true },
        }),
      ).toMatchObject({
        monitorsResumed: 2,
        customDomainsSkipped: [],
        ssoRestored: true,
      });
      const { ws } = await state(tx, s.ws.id);
      expect(selectWorkspaceSchema.parse(ws).limits).toEqual(s.ws.limits);
      expect(ws?.subscriptionId).toBe("sub_svc_grace_2");
    });
  });

  test("limits set by hand for the new deal win over the old ones", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const negotiated = { ...getLimits("team"), monitors: 500 };
      await resubscribe(s.ctx, negotiated);

      await restoreDowngradedWorkspace({
        ctx: s.ctx,
        input: { restoreLimits: true },
      });
      const { ws } = await state(tx, s.ws.id);
      expect(selectWorkspaceSchema.parse(ws).limits.monitors).toBe(500);
    });
  });

  test("restores only what the new plan holds", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      await resubscribe(s.ctx, {
        ...getLimits("team"),
        monitors: 2,
        "custom-domain": false,
        sso: false,
      });

      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        monitorsResumed: 1,
        monitorsLeftPaused: 1,
        customDomains: [],
        customDomainsSkipped: ["private.grace.test", "second.grace.test"],
        customDomainsTaken: [],
        ssoRestored: false,
        ssoSkipped: true,
      });
      expect((await state(tx, s.ws.id)).active).toEqual(
        s.monitorIds.slice(0, 2),
      );
    });
  });

  test("skips what changed since: a deleted monitor, a page gone", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      await tx
        .update(monitor)
        .set({ deletedAt: new Date() })
        .where(eq(monitor.id, s.monitorIds[1]));
      await tx.delete(page).where(eq(page.id, s.pages[1].id));
      await resubscribe(s.ctx);

      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        monitorsResumed: 1,
        customDomains: [
          { pageId: s.pages[0].id, domain: "private.grace.test" },
        ],
      });
    });
  });

  test("reads a config written before later fields existed", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await tx.insert(workspaceDowngradeGrace).values({
        workspaceId: s.ws.id,
        trimAt: new Date(),
        config: { previousPlan: "team" },
      });
      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        monitorsResumed: 0,
        customDomains: [],
        ssoRestored: false,
      });
    });
  });
});

describe("getDowngradeGrace", () => {
  const free = (s: { ctx: ServiceContext }): ServiceContext => ({
    ...s.ctx,
    workspace: { ...s.ctx.workspace, plan: "free" },
  });

  test("shows what comes back and what is deleted otherwise", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      expect(await getDowngradeGrace({ ctx: free(s) })).toBeNull();
      await startDowngradeGrace({ ctx: s.ctx });

      expect(await getDowngradeGrace({ ctx: free(s) })).toEqual({
        trimAt: expect.any(Date),
        daysLeft: DOWNGRADE_GRACE_DAYS,
        switchedOff: {
          monitors: 2,
          customDomains: ["private.grace.test", "second.grace.test"],
          sso: true,
        },
        deletedLater: {
          pages: ["Second"],
          members: 1,
          invitations: 1,
          notifications: 1,
        },
      });
      // paying again: nothing to announce, even before the restore ran
      expect(await getDowngradeGrace({ ctx: s.ctx })).toBeNull();
    });
  });

  test("is null when the downgrade cost nothing, or the time is up", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const row = eq(workspaceDowngradeGrace.workspaceId, s.ws.id);

      await tx
        .update(workspaceDowngradeGrace)
        .set({ trimAt: new Date(Date.now() - 1_000) })
        .where(row);
      expect(await getDowngradeGrace({ ctx: free(s) })).toBeNull();

      await tx
        .update(workspaceDowngradeGrace)
        .set({ trimAt: afterGrace(), config: { previousPlan: "starter" } })
        .where(row);
      expect(await getDowngradeGrace({ ctx: free(s) })).not.toBeNull();
      await tx.delete(page).where(eq(page.id, s.pages[1].id));
      await tx
        .delete(notification)
        .where(eq(notification.workspaceId, s.ws.id));
      await tx.delete(invitation).where(eq(invitation.workspaceId, s.ws.id));
      await tx
        .delete(usersToWorkspaces)
        .where(
          and(
            eq(usersToWorkspaces.workspaceId, s.ws.id),
            ne(usersToWorkspaces.role, "owner"),
          ),
        );
      expect(await getDowngradeGrace({ ctx: free(s) })).toBeNull();
    });
  });
});

describe("deleteAccount during the grace period", () => {
  test("trims at once, so no teammate is left in an ownerless workspace", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });

      await deleteAccount({
        ctx: { ...s.ctx, actor: { type: "user", userId: 910_001 } },
      });

      const after = await state(tx, s.ws.id);
      expect(after.grace).toBeUndefined();
      expect(after.active).toEqual([]);
      expect(after.pages).toEqual([]);
      expect(after.members).toBe(1); // the owner's row is kept on purpose
    });
  });
});

describe("a co-owner", () => {
  test("keeps the grace period when the other owner leaves", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await tx
        .update(usersToWorkspaces)
        .set({ role: "owner" })
        .where(eq(usersToWorkspaces.workspaceId, s.ws.id));
      await startDowngradeGrace({ ctx: s.ctx });

      await deleteAccount({
        ctx: { ...s.ctx, actor: { type: "user", userId: 910_001 } },
      });

      const after = await state(tx, s.ws.id);
      expect(after.grace).toBeDefined();
      expect(after.pages).toHaveLength(2);
    });
  });
});

describe("a private page made public on free", () => {
  test("is indexable, as free has no switch for it", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const { ws } = await state(tx, s.ws.id);

      await updatePagePasswordProtection({
        ctx: { ...s.ctx, workspace: selectWorkspaceSchema.parse(ws) },
        input: { id: s.pages[0].id, accessType: "public" },
      });
      const kept = (await state(tx, s.ws.id)).pages.find(
        (p) => p.id === s.pages[0].id,
      );
      expect(kept).toMatchObject({ accessType: "public", allowIndex: true });
    });
  });
});

describe("trimExpiredDowngrade", () => {
  test("waits a day past the deadline for a late payment", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const now = new Date(Date.now() + (DOWNGRADE_GRACE_DAYS + 0.5) * DAY);

      expect(await listExpiredDowngradeGraces({ now, db: tx })).not.toContain(
        s.ws.id,
      );
      const input = { workspaceId: s.ws.id, now };
      expect(await trimExpiredDowngrade({ input, db: tx })).toBeNull();
      expect((await state(tx, s.ws.id)).grace).toBeDefined();
    });
  });

  test("does nothing before the grace period is over", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });

      expect(await listExpiredDowngradeGraces({ db: tx })).not.toContain(
        s.ws.id,
      );
      expect(
        await trimExpiredDowngrade({ input: { workspaceId: s.ws.id }, db: tx }),
      ).toBeNull();
      const after = await state(tx, s.ws.id);
      expect(after.pages).toHaveLength(2);
      expect(after.grace).toBeDefined();
    });
  });

  test("trims to the free plan once it is over, and only once", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      const now = afterGrace();
      expect(await listExpiredDowngradeGraces({ now, db: tx })).toContain(
        s.ws.id,
      );

      const input = { workspaceId: s.ws.id, now };
      const result = await trimExpiredDowngrade({ input, db: tx });
      expect(result).toMatchObject({
        previousPlan: "team",
        trimmed: {
          pagesDeleted: ["Second"],
          notificationsDeleted: 1,
          invitationsDeleted: 1,
          membersRemoved: ["m@example.test"],
        },
      });
      const after = await state(tx, s.ws.id);
      // private stays private, whatever the plan
      expect(after.pages).toMatchObject([
        { title: "Private", accessType: "password", password: "hunter2" },
      ]);
      expect(after.channels).toBe(1);
      expect(after.members).toBe(1);
      expect(after.grace).toBeUndefined();
      expect(await trimExpiredDowngrade({ input, db: tx })).toBeNull();
    });
  });

  test("never trims a workspace that pays again", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await startDowngradeGrace({ ctx: s.ctx });
      await resubscribe(s.ctx);

      expect(
        await trimExpiredDowngrade({
          input: { workspaceId: s.ws.id, now: afterGrace() },
          db: tx,
        }),
      ).toBeNull();
      expect((await state(tx, s.ws.id)).pages).toHaveLength(2);
      // a restore Stripe is still retrying finds what it needs
      expect(await restoreDowngradedWorkspace({ ctx: s.ctx })).toMatchObject({
        monitorsResumed: 2,
      });
    });
  });
});
