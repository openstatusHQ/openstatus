import { eq } from "@openstatus/db";
import {
  invitation,
  monitor,
  notification,
  page,
  selectWorkspaceSchema,
  user,
  usersToWorkspaces,
  workspace,
} from "@openstatus/db/src/schema";
import { getLimits } from "@openstatus/db/src/schema/plan/utils";
import { describe, expect, test } from "vitest";

import {
  expectAuditRow,
  makeApiKeyCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { DrizzleTx, ServiceContext } from "../../context";
import { ForbiddenError } from "../../errors";
import {
  downgradeWorkspaceToFree,
  previewWorkspaceDowngrade,
} from "../index.ts";

const OLDEST = new Date("2020-01-01T00:00:00Z");
const NEWER = new Date("2021-01-01T00:00:00Z");

/**
 * Insert a self-contained `team` workspace with everything the free tier
 * can't hold: two active monitors, two pages (the survivor carrying paid
 * access features), two notifications, an owner + two members, and a
 * pending + accepted invitation. Everything is scoped to the returned
 * workspace so assertions don't collide with seed data. Rolled back by the
 * enclosing `withTestTransaction`.
 */
async function seedTeamWorkspace(tx: DrizzleTx) {
  const wsRow = await tx
    .insert(workspace)
    .values({
      slug: "svc-downgrade-test",
      name: "Downgrade Test",
      plan: "team",
      stripeId: "cus_svc_downgrade_test",
      subscriptionId: "sub_svc_downgrade_test",
      limits: JSON.stringify(getLimits("team")),
    })
    .returning()
    .get();
  const ws = selectWorkspaceSchema.parse(wsRow);

  const ownerUserId = 900_001;
  const memberAId = 900_002;
  const memberBId = 900_003;
  await tx.insert(user).values([
    { id: ownerUserId, tenantId: "svc-downgrade-owner" },
    {
      id: memberAId,
      tenantId: "svc-downgrade-member-a",
      email: "svc-downgrade-member-a@example.test",
    },
    { id: memberBId, tenantId: "svc-downgrade-member-b" },
  ]);
  await tx.insert(usersToWorkspaces).values([
    { workspaceId: ws.id, userId: ownerUserId, role: "owner" },
    { workspaceId: ws.id, userId: memberAId, role: "member" },
    { workspaceId: ws.id, userId: memberBId, role: "admin" },
  ]);

  const oldestMonitor = await tx
    .insert(monitor)
    .values({
      workspaceId: ws.id,
      url: "https://oldest.example.com",
      active: true,
      createdAt: OLDEST,
    })
    .returning()
    .get();
  const newerMonitor = await tx
    .insert(monitor)
    .values({
      workspaceId: ws.id,
      url: "https://newer.example.com",
      active: true,
      createdAt: NEWER,
    })
    .returning()
    .get();

  const keptPage = await tx
    .insert(page)
    .values({
      workspaceId: ws.id,
      title: "Kept Page",
      description: "",
      slug: "svc-downgrade-kept",
      customDomain: "status.acme.test",
      senderDomain: "acme.test",
      senderDomainResendId: "re_kept",
      senderDomainStatus: "verified",
      password: "hunter2",
      accessType: "password",
      allowIndex: false,
      defaultTimezone: "Asia/Tokyo",
      defaultLocale: "fr",
      locales: ["en", "fr"],
      createdAt: OLDEST,
    })
    .returning()
    .get();
  const deletedPage = await tx
    .insert(page)
    .values({
      workspaceId: ws.id,
      title: "Deleted Page",
      description: "",
      slug: "svc-downgrade-deleted",
      customDomain: "",
      senderDomain: "eu.acme.test",
      senderDomainResendId: "re_deleted",
      senderDomainStatus: "pending",
      createdAt: NEWER,
    })
    .returning()
    .get();

  const emailNotification = await tx
    .insert(notification)
    .values({
      workspaceId: ws.id,
      name: "keep-email",
      provider: "email",
      data: "{}",
      createdAt: NEWER,
    })
    .returning()
    .get();
  const discordNotification = await tx
    .insert(notification)
    .values({
      workspaceId: ws.id,
      name: "drop-discord",
      provider: "discord",
      data: "{}",
      createdAt: OLDEST,
    })
    .returning()
    .get();

  const pendingInvitation = await tx
    .insert(invitation)
    .values({
      workspaceId: ws.id,
      email: "pending@example.test",
      token: "svc-downgrade-pending",
      expiresAt: NEWER,
    })
    .returning()
    .get();
  const acceptedInvitation = await tx
    .insert(invitation)
    .values({
      workspaceId: ws.id,
      email: "accepted@example.test",
      token: "svc-downgrade-accepted",
      expiresAt: NEWER,
      acceptedAt: OLDEST,
    })
    .returning()
    .get();

  return {
    ws,
    ownerUserId,
    memberAId,
    memberBId,
    oldestMonitor,
    newerMonitor,
    keptPage,
    deletedPage,
    emailNotification,
    discordNotification,
    pendingInvitation,
    acceptedInvitation,
  };
}

describe("downgradeWorkspaceToFree", () => {
  test("flips the plan to free and resets billing columns", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };
      await tx
        .update(workspace)
        .set({ trialEndsAt: new Date("2027-01-01T00:00:00Z") })
        .where(eq(workspace.id, s.ws.id));

      await downgradeWorkspaceToFree({ ctx });

      const after = await tx
        .select()
        .from(workspace)
        .where(eq(workspace.id, s.ws.id))
        .get();
      expect(after?.plan).toBe("free");
      expect(after?.subscriptionId).toBeNull();
      expect(after?.paidUntil).toBeNull();
      expect(after?.endsAt).toBeNull();
      expect(after?.trialEndsAt).toBeNull();
      // Compare parsed content, not the raw string — the verb persists
      // `limitsSchema`-canonicalised JSON (key order differs from the
      // config object returned by `getLimits`).
      expect(JSON.parse(after?.limits ?? "{}")).toEqual(getLimits("free"));

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "workspace.update",
        entityType: "workspace",
        entityId: s.ws.id,
        actorType: "system",
        db: tx,
      });

      const [wsAudit] = await readAuditLog({
        workspaceId: s.ws.id,
        entityType: "workspace",
        entityId: s.ws.id,
        db: tx,
      });
      expect(wsAudit?.metadata).toMatchObject({
        reason: "subscription_deleted",
        from: "team",
        to: "free",
      });
    });
  });

  test("stamps the given reason instead of the default", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const withSso = await tx
        .update(workspace)
        .set({ workosOrganizationId: "org_downgrade_reason", ssoEnabled: true })
        .where(eq(workspace.id, s.ws.id))
        .returning()
        .get();
      const ctx: ServiceContext = {
        workspace: selectWorkspaceSchema.parse(withSso),
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      await downgradeWorkspaceToFree({ ctx, input: { reason: "trial_ended" } });

      const [wsAudit] = await readAuditLog({
        workspaceId: s.ws.id,
        entityType: "workspace",
        entityId: s.ws.id,
        db: tx,
      });
      expect(wsAudit?.metadata).toMatchObject({ reason: "trial_ended" });
      const [ssoAudit] = await readAuditLog({
        workspaceId: s.ws.id,
        entityType: "workspace_sso",
        entityId: s.ws.id,
        db: tx,
      });
      expect(ssoAudit?.metadata).toMatchObject({ reason: "trial_ended" });
    });
  });

  test("deactivates all but the oldest active monitor", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      await downgradeWorkspaceToFree({ ctx });

      const oldest = await tx
        .select()
        .from(monitor)
        .where(eq(monitor.id, s.oldestMonitor.id))
        .get();
      const newer = await tx
        .select()
        .from(monitor)
        .where(eq(monitor.id, s.newerMonitor.id))
        .get();
      expect(oldest?.active).toBe(true);
      expect(newer?.active).toBe(false);

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "monitor.update",
        entityType: "monitor",
        entityId: s.newerMonitor.id,
        db: tx,
      });
    });
  });

  test("deletes all but the oldest page and resets the survivor, but leaves it private", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      const { customDomains, senderDomainResendIds } =
        await downgradeWorkspaceToFree({ ctx });
      expect(customDomains).toContain("status.acme.test");
      expect(senderDomainResendIds.sort()).toEqual(["re_deleted", "re_kept"]);

      const deleted = await tx
        .select()
        .from(page)
        .where(eq(page.id, s.deletedPage.id))
        .get();
      expect(deleted).toBeUndefined();

      const kept = await tx
        .select()
        .from(page)
        .where(eq(page.id, s.keptPage.id))
        .get();
      expect(kept?.customDomain).toBe("");
      expect(kept?.accessType).toBe("password");
      expect(kept?.password).toBe("hunter2");
      expect(kept?.allowIndex).toBe(false);
      expect(kept?.senderDomain).toBeNull();
      expect(kept?.senderDomainResendId).toBeNull();
      expect(kept?.senderDomainStatus).toBeNull();
      // so is the page time zone
      expect(kept?.defaultTimezone).toBe("UTC");
      // and translations: back to English only
      expect(kept?.defaultLocale).toBe("en");
      expect(kept?.locales).toBeNull();

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "page.delete",
        entityType: "page",
        entityId: s.deletedPage.id,
        db: tx,
      });
      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "page.update",
        entityType: "page",
        entityId: s.keptPage.id,
        db: tx,
      });
    });
  });

  test("a kept public page is indexable again", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      await tx
        .update(page)
        .set({ accessType: "public", password: null })
        .where(eq(page.id, s.keptPage.id));

      await downgradeWorkspaceToFree({
        ctx: {
          workspace: s.ws,
          actor: { type: "system", job: "stripe-subscription-deleted" },
          db: tx,
        },
      });

      const kept = await tx
        .select()
        .from(page)
        .where(eq(page.id, s.keptPage.id))
        .get();
      expect(kept).toMatchObject({ accessType: "public", allowIndex: true });
    });
  });

  test("keeps the email notification, deletes the rest", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      await downgradeWorkspaceToFree({ ctx });

      const kept = await tx
        .select()
        .from(notification)
        .where(eq(notification.id, s.emailNotification.id))
        .get();
      const dropped = await tx
        .select()
        .from(notification)
        .where(eq(notification.id, s.discordNotification.id))
        .get();
      expect(kept).toBeDefined();
      expect(dropped).toBeUndefined();

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "notification.delete",
        entityType: "notification",
        entityId: s.discordNotification.id,
        db: tx,
      });
    });
  });

  test("removes every non-owner member, one audit row each", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      await downgradeWorkspaceToFree({ ctx });

      const remaining = await tx
        .select()
        .from(usersToWorkspaces)
        .where(eq(usersToWorkspaces.workspaceId, s.ws.id))
        .all();
      expect(remaining.map((r) => r.userId).sort()).toEqual([s.ownerUserId]);

      for (const userId of [s.memberAId, s.memberBId]) {
        await expectAuditRow({
          workspaceId: s.ws.id,
          action: "member.delete",
          entityType: "member",
          entityId: userId,
          actorType: "system",
          db: tx,
        });
      }
    });
  });

  test("deletes pending invitations but keeps accepted ones", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      await downgradeWorkspaceToFree({ ctx });

      const pending = await tx
        .select()
        .from(invitation)
        .where(eq(invitation.id, s.pendingInvitation.id))
        .get();
      const accepted = await tx
        .select()
        .from(invitation)
        .where(eq(invitation.id, s.acceptedInvitation.id))
        .get();
      expect(pending).toBeUndefined();
      expect(accepted).toBeDefined();

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "invitation.delete",
        entityType: "invitation",
        entityId: s.pendingInvitation.id,
        db: tx,
      });

      const acceptedAudit = await readAuditLog({
        workspaceId: s.ws.id,
        entityType: "invitation",
        entityId: s.acceptedInvitation.id,
        db: tx,
      });
      expect(acceptedAudit).toHaveLength(0);
    });
  });

  test("returns what the cascade actually trimmed", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      const { trimmed } = await downgradeWorkspaceToFree({ ctx });

      expect(trimmed).toEqual({
        monitorsDeactivated: 1,
        pagesDeleted: ["Deleted Page"],
        keptPageTitle: "Kept Page",
        notificationsDeleted: 1,
        invitationsDeleted: 1,
        membersRemovedCount: 2,
        // member B has no email on file and cannot be notified
        membersRemoved: ["svc-downgrade-member-a@example.test"],
      });
    });
  });

  test("preview matches what the downgrade then trims, and changes nothing", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        workspace: s.ws,
        actor: { type: "system", job: "stripe-subscription-updated" },
        db: tx,
      };

      const { customDomains, ssoEnabled, ...preview } =
        await previewWorkspaceDowngrade({ ctx });

      expect(customDomains).toEqual(["status.acme.test"]);
      expect(ssoEnabled).toBe(false);
      const pages = await tx
        .select()
        .from(page)
        .where(eq(page.workspaceId, s.ws.id))
        .all();
      expect(pages.length).toBe(2);

      const { trimmed } = await downgradeWorkspaceToFree({ ctx });
      expect(preview).toEqual(trimmed);
    });
  });

  test("returns an empty trim for a workspace with nothing to remove", async () => {
    await withTestTransaction(async (tx) => {
      const wsRow = await tx
        .insert(workspace)
        .values({
          slug: "svc-downgrade-empty",
          name: "Empty",
          plan: "team",
          limits: JSON.stringify(getLimits("team")),
        })
        .returning()
        .get();
      const ctx: ServiceContext = {
        workspace: selectWorkspaceSchema.parse(wsRow),
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      const { trimmed } = await downgradeWorkspaceToFree({ ctx });

      expect(trimmed).toEqual({
        monitorsDeactivated: 0,
        pagesDeleted: [],
        keptPageTitle: null,
        notificationsDeleted: 0,
        invitationsDeleted: 0,
        membersRemovedCount: 0,
        membersRemoved: [],
      });
    });
  });

  test("rejects a read-only api key actor", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        ...makeApiKeyCtx(s.ws, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };

      await expect(downgradeWorkspaceToFree({ ctx })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  test("rejects write key: admin verbs need the admin scope", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);
      const ctx: ServiceContext = {
        ...makeApiKeyCtx(s.ws, {
          keyId: "k-write",
          userId: 1,
          scopes: ["write"],
        }),
        db: tx,
      };

      await expect(downgradeWorkspaceToFree({ ctx })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  test("disables SSO so JIT cannot re-add the trimmed members", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seedTeamWorkspace(tx);

      const withSso = await tx
        .update(workspace)
        .set({ workosOrganizationId: "org_downgrade_test", ssoEnabled: true })
        .where(eq(workspace.id, s.ws.id))
        .returning()
        .get();

      const ctx: ServiceContext = {
        workspace: selectWorkspaceSchema.parse(withSso),
        actor: { type: "system", job: "stripe-subscription-deleted" },
        db: tx,
      };

      const result = await downgradeWorkspaceToFree({ ctx });
      expect(result.ssoDisabled).toBe(true);

      const after = await tx
        .select()
        .from(workspace)
        .where(eq(workspace.id, s.ws.id))
        .get();
      expect(after?.ssoEnabled).toBe(false);
      // Organization link is kept so a re-upgrade doesn't require reconnecting.
      expect(after?.workosOrganizationId).toBe("org_downgrade_test");

      await expectAuditRow({
        workspaceId: s.ws.id,
        action: "workspace_sso.update",
        entityType: "workspace_sso",
        entityId: s.ws.id,
        db: tx,
      });
    });
  });
});
