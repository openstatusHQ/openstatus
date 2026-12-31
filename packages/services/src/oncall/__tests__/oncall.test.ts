import { db, eq } from "@openstatus/db";
import {
  type Scope,
  oauthClient,
  oauthGrant,
  oncallDevice,
  usersToWorkspaces,
} from "@openstatus/db/src/schema";
import type { DeviceConfiguration } from "@openstatus/db/src/schema/oncall/validation";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  clearAuditLog,
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  ValidationError,
} from "../../errors";
import {
  isAppVersionTooOld,
  MINIMUM_SUPPORTED_APP_VERSION,
} from "../constants";
import {
  acknowledgeTestPush,
  getOnCallMobileSession,
  listMyDevices,
  registerDevice,
  reportDeviceState,
  sendTestPush,
  unregisterDevice,
} from "../index";
import { deriveDeviceReadiness } from "../readiness";

const iosReady: DeviceConfiguration = {
  platform: "ios",
  deviceName: "iPhone",
  appVersion: "1.2.0",
  osVersion: "18.0",
  notificationPermission: "granted",
  criticalAlerts: "granted",
  timeSensitive: true,
};

let ctx: ServiceContext;
let workspaceId: number;
let userId: number;
let otherUserId: number;
let grantId: number;
let otherGrantCtx: ServiceContext;
let clientId: string;

function mobileCtx(
  overrides: { grantId?: number; userId?: number; scopes?: Scope[] } = {},
): ServiceContext {
  const gid = overrides.grantId ?? grantId;
  return {
    ...makeApiKeyCtx(ctx.workspace, {
      keyId: `oat_${gid}`,
      userId: overrides.userId ?? userId,
      scopes: overrides.scopes ?? ["incidents:read", "incidents:write"],
    }),
    grantId: gid,
  };
}

async function insertGrant(args: {
  userId: number;
  workspaceId: number;
}): Promise<number> {
  const suffix = crypto.randomUUID();
  const [row] = await db
    .insert(oauthGrant)
    .values({
      clientId,
      userId: args.userId,
      workspaceId: args.workspaceId,
      scope: ["incidents:read", "incidents:write"] as never,
      accessTokenHash: `access-${suffix}`,
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      refreshTokenHash: `refresh-${suffix}`,
      refreshTokenExpiresAt: new Date(Date.now() + 90 * 24 * 3_600_000),
    })
    .returning();
  if (!row) throw new Error("grant insert failed");
  return row.id;
}

beforeAll(async () => {
  const team = await createWorkspaceFixture("team");
  workspaceId = team.workspace.id;
  userId = team.userId;
  ctx = makeApiKeyCtx(team.workspace, {
    keyId: "oat_pending",
    userId,
    scopes: ["incidents:read", "incidents:write"],
  });

  const other = await createWorkspaceFixture("team");
  otherUserId = other.userId;
  // Other user is a member of the team workspace too, under its own grant.
  await db.insert(usersToWorkspaces).values({
    userId: otherUserId,
    workspaceId,
    role: "member",
  });

  clientId = `oncall-test-${crypto.randomUUID()}`;
  await db.insert(oauthClient).values({
    clientId,
    name: "Oncall test client",
    redirectUris: ["https://app.openstatus.dev/oauth/mobile/callback"],
  });

  grantId = await insertGrant({ userId, workspaceId });
  ctx = mobileCtx();

  const otherGrantId = await insertGrant({
    userId: otherUserId,
    workspaceId,
  });
  otherGrantCtx = {
    ...makeApiKeyCtx(ctx.workspace, {
      keyId: `oat_${otherGrantId}`,
      userId: otherUserId,
      scopes: ["incidents:read", "incidents:write"],
    }),
    grantId: otherGrantId,
  };
});

afterAll(async () => {
  await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
  await db
    .delete(usersToWorkspaces)
    .where(eq(usersToWorkspaces.userId, otherUserId));
  await clearAuditLog(workspaceId);
});

describe("oncall device verbs", () => {
  test("register binds the grant and never returns the push token", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    const device = await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: "ExponentPushToken[secret]",
        configuration: iosReady,
      },
    });

    expect(device.installationId).toBe(installationId);
    expect(device.readiness).toBe("ready");
    expect(device).not.toHaveProperty("expoPushToken");
    expect(JSON.stringify(device)).not.toContain("ExponentPushToken");

    await expectAuditRow({
      workspaceId,
      action: "oncall_device.create",
      entityType: "oncall_device",
      entityId: device.id,
      actorType: "apiKey",
    });
  });

  test("session actor without a grant cannot register a device", async () => {
    const noGrant: ServiceContext = {
      ...ctx,
      actor: { type: "user", userId },
      grantId: undefined,
    };
    await expect(
      registerDevice({
        ctx: noGrant,
        input: {
          installationId: `inst-${crypto.randomUUID()}`,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("feature gate rejects every verb when alerts is not enabled", async () => {
    const processEnv: Record<string, string | undefined> = process.env;
    const saved = processEnv.OPENSTATUS_FEATURES;
    delete processEnv.OPENSTATUS_FEATURES;
    try {
      const installationId = `inst-${crypto.randomUUID()}`;
      await expect(
        registerDevice({
          ctx,
          input: { installationId, configuration: iosReady },
        }),
      ).rejects.toThrow(ForbiddenError);
      await expect(listMyDevices({ ctx })).rejects.toThrow(ForbiddenError);
      await expect(
        getOnCallMobileSession({ ctx, input: { appVersion: "1.2.0" } }),
      ).rejects.toThrow(ForbiddenError);
    } finally {
      if (saved !== undefined) processEnv.OPENSTATUS_FEATURES = saved;
    }
  });

  test("non-member actor is rejected even with a grant", async () => {
    const outsider = await createWorkspaceFixture("team");
    const outsiderCtx: ServiceContext = {
      ...makeApiKeyCtx(ctx.workspace, {
        keyId: "oat_outsider",
        userId: outsider.userId,
        scopes: ["incidents:read", "incidents:write"],
      }),
      grantId,
    };
    await expect(
      registerDevice({
        ctx: outsiderCtx,
        input: {
          installationId: `inst-${crypto.randomUUID()}`,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("read-only scope cannot register a device", async () => {
    await expect(
      registerDevice({
        ctx: mobileCtx({ scopes: ["incidents:read"] }),
        input: {
          installationId: `inst-${crypto.randomUUID()}`,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("report/unregister cannot touch another user's device", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: "ExponentPushToken[abc]",
        configuration: iosReady,
      },
    });

    await expect(
      reportDeviceState({
        ctx: otherGrantCtx,
        input: { installationId, configuration: iosReady },
      }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      unregisterDevice({ ctx: otherGrantCtx, input: { installationId } }),
    ).rejects.toThrow(NotFoundError);

    const reported = await reportDeviceState({
      ctx,
      input: {
        installationId,
        configuration: { ...iosReady, deviceName: "Renamed" },
      },
    });
    expect(reported.configuration?.deviceName).toBe("Renamed");

    await unregisterDevice({ ctx, input: { installationId } });
    const mine = await listMyDevices({ ctx });
    expect(mine.map((d) => d.installationId)).not.toContain(installationId);
  });

  test("re-register rebinds the installation to the new grant", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    const newGrantId = await insertGrant({ userId, workspaceId });
    const newCtx = mobileCtx({ grantId: newGrantId });
    await registerDevice({
      ctx: newCtx,
      input: {
        installationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    expect(
      (await listMyDevices({ ctx })).map((d) => d.installationId),
    ).not.toContain(installationId);
    expect(
      (await listMyDevices({ ctx: newCtx })).map((d) => d.installationId),
    ).toContain(installationId);
  });

  test("same-user workspace transfer requires the prior grant to be revoked", async () => {
    const other = await createWorkspaceFixture("team");
    await db.insert(usersToWorkspaces).values({
      userId,
      workspaceId: other.workspace.id,
      role: "member",
    });
    const otherGrantId = await insertGrant({
      userId,
      workspaceId: other.workspace.id,
    });
    const otherCtx: ServiceContext = {
      ...makeApiKeyCtx(other.workspace, {
        keyId: `oat_${otherGrantId}`,
        userId,
        scopes: ["incidents:read", "incidents:write"],
      }),
      grantId: otherGrantId,
    };

    const installationId = `inst-${crypto.randomUUID()}`;
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: { installationId, expoPushToken: token, configuration: iosReady },
    });

    // Prior grant still live: transfer is refused.
    await expect(
      registerDevice({
        ctx: otherCtx,
        input: {
          installationId,
          expoPushToken: token,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    // Re-consent flow revokes the prior grant first; then it transfers.
    await db
      .update(oauthGrant)
      .set({ revokedAt: new Date() })
      .where(eq(oauthGrant.id, grantId));
    const moved = await registerDevice({
      ctx: otherCtx,
      input: {
        installationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });
    expect(moved.installationId).toBe(installationId);
    expect(
      (await listMyDevices({ ctx: otherCtx })).map((d) => d.installationId),
    ).toContain(installationId);

    await db
      .delete(usersToWorkspaces)
      .where(eq(usersToWorkspaces.userId, userId));
    // Restore this suite's primary membership row.
    await db.insert(usersToWorkspaces).values({
      userId,
      workspaceId,
      role: "member",
    });
  });

  test("different user may register a device whose prior grant is revoked; old token is cleared", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    const oldToken = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: oldToken,
        configuration: iosReady,
      },
    });

    // Prior grant revoked (signed out): the dead binding releases.
    await db
      .update(oauthGrant)
      .set({ revokedAt: new Date() })
      .where(eq(oauthGrant.id, grantId));
    try {
      const claimed = await registerDevice({
        ctx: otherGrantCtx,
        input: { installationId, configuration: iosReady },
      });
      expect(claimed.installationId).toBe(installationId);
      // No token carried over: device reports incomplete setup.
      expect(claimed.readiness).toBe("setup_incomplete");
    } finally {
      // Other tests share this grant; un-revoke it.
      await db
        .update(oauthGrant)
        .set({ revokedAt: null })
        .where(eq(oauthGrant.id, grantId));
    }
  });

  test("another user cannot rebind an installation by id alone", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });

    await expect(
      registerDevice({
        ctx: otherGrantCtx,
        input: {
          installationId,
          expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    const mine = await listMyDevices({ ctx });
    expect(mine.map((d) => d.installationId)).toContain(installationId);
  });

  test("a push token held by another device conflicts instead of moving", async () => {
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: {
        installationId: `inst-${crypto.randomUUID()}`,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    await expect(
      registerDevice({
        ctx,
        input: {
          installationId: `inst-${crypto.randomUUID()}`,
          expoPushToken: token,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ConflictError);
  });

  test("a token held by another user's device conflicts even across workspaces", async () => {
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    await expect(
      registerDevice({
        ctx: otherGrantCtx,
        input: {
          installationId: `inst-${crypto.randomUUID()}`,
          expoPushToken: token,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ConflictError);
    // The original owner keeps the row and its token; nothing moved.
    const holder = await db
      .select({
        userId: oncallDevice.userId,
        workspaceId: oncallDevice.workspaceId,
      })
      .from(oncallDevice)
      .where(eq(oncallDevice.expoPushToken, token))
      .get();
    expect(holder?.userId).toBe(userId);
    expect(holder?.workspaceId).toBe(workspaceId);
  });

  test("a reinstall claims the same Expo token once the old grant is revoked", async () => {
    const oldInstallationId = `inst-${crypto.randomUUID()}`;
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: {
        installationId: oldInstallationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    // Reinstall: fresh installation id, same device token, re-consented grant.
    const freshGrantId = await insertGrant({ userId, workspaceId });
    const reinstated = mobileCtx({ grantId: freshGrantId });
    const newInstallationId = `inst-${crypto.randomUUID()}`;

    // The old grant is still live: the token cannot move yet.
    await expect(
      registerDevice({
        ctx: reinstated,
        input: {
          installationId: newInstallationId,
          expoPushToken: token,
          configuration: iosReady,
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Sign-out revokes the old grant; the dead binding releases on reinstall.
    await db
      .update(oauthGrant)
      .set({ revokedAt: new Date() })
      .where(eq(oauthGrant.id, grantId));
    try {
      const claimed = await registerDevice({
        ctx: reinstated,
        input: {
          installationId: newInstallationId,
          expoPushToken: token,
          configuration: iosReady,
        },
      });
      expect(claimed.readiness).toBe("ready");
    } finally {
      await db
        .update(oauthGrant)
        .set({ revokedAt: null })
        .where(eq(oauthGrant.id, grantId));
    }
  });

  test("a stale pending marker is taken over instead of wedging the device", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });
    const setNonce = (value: string) =>
      db
        .update(oncallDevice)
        .set({ testNonce: value })
        .where(eq(oncallDevice.installationId, installationId));

    // A fresh in-flight marker still serializes sends.
    await setNonce(`pending:fresh@${Date.now()}`);
    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        { sender: async () => ({ deviceNotRegistered: false }) },
      ),
    ).rejects.toThrow(ConflictError);

    // A marker older than the stale bound is a send whose process died:
    // takeover succeeds and settles to the plain sent nonce.
    await setNonce(`pending:before-crash@${Date.now() - 60_000}`);
    const sent = await sendTestPush(
      { ctx, input: { installationId } },
      { sender: async () => ({ deviceNotRegistered: false }) },
    );
    expect(sent.testNonce).toBeTruthy();
    const row = await db
      .select({
        testNonce: oncallDevice.testNonce,
        testSentAt: oncallDevice.testSentAt,
      })
      .from(oncallDevice)
      .where(eq(oncallDevice.installationId, installationId))
      .get();
    expect(row?.testNonce).toBe(sent.testNonce);
    expect(row?.testSentAt).not.toBeNull();
  });

  test("a failed takeover restores the nonce under the stale marker", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });
    await db
      .update(oncallDevice)
      .set({ testNonce: `pending:before-crash@${Date.now() - 60_000}` })
      .where(eq(oncallDevice.installationId, installationId));

    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        {
          sender: async () => {
            throw new Error("Expo push request failed: 503");
          },
        },
      ),
    ).rejects.toThrow("503");

    const row = await db
      .select({ testNonce: oncallDevice.testNonce })
      .from(oncallDevice)
      .where(eq(oncallDevice.installationId, installationId))
      .get();
    // The dead send's predecessor — never a re-parked marker.
    expect(row?.testNonce).toBe("before-crash");
  });

  test("resubmitting the same token preserves invalidation; a new token clears it", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: { installationId, expoPushToken: token, configuration: iosReady },
    });
    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        { sender: async () => ({ deviceNotRegistered: true }) },
      ),
    ).rejects.toThrow(PreconditionFailedError);

    const resubmitted = await registerDevice({
      ctx,
      input: { installationId, expoPushToken: token, configuration: iosReady },
    });
    expect(resubmitted.tokenInvalidatedAt).not.toBeNull();
    expect(resubmitted.readiness).toBe("unreachable");

    const rotated = await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });
    expect(rotated.tokenInvalidatedAt).toBeNull();
    expect(rotated.readiness).toBe("ready");
  });

  test("test push without a token is a precondition failure and stamps nothing", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: { installationId, configuration: iosReady },
    });

    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        { sender: async () => ({ deviceNotRegistered: false }) },
      ),
    ).rejects.toThrow(PreconditionFailedError);

    const device = (await listMyDevices({ ctx })).find(
      (d) => d.installationId === installationId,
    );
    expect(device?.testSentAt).toBeNull();
    expect(device?.testAckedAt).toBeNull();
  });

  test("sender failure propagates and stamps nothing", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });

    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        {
          sender: async () => {
            throw new Error("Expo push request failed: 503");
          },
        },
      ),
    ).rejects.toThrow("Expo push request failed");

    const device = (await listMyDevices({ ctx })).find(
      (d) => d.installationId === installationId,
    );
    expect(device?.testSentAt).toBeNull();
  });

  test("test push lifecycle: send, wrong nonce rejected, ack stamps", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: token,
        configuration: iosReady,
      },
    });

    const sent: { token?: string; nonce?: string } = {};
    const { testNonce } = await sendTestPush(
      { ctx, input: { installationId } },
      {
        sender: async ({ token, nonce }) => {
          sent.token = token;
          sent.nonce = nonce;
          return { deviceNotRegistered: false };
        },
      },
    );
    expect(sent.token).toBe(token);
    expect(sent.nonce).toBe(testNonce);

    await expect(
      acknowledgeTestPush({
        ctx,
        input: { installationId, testNonce: "wrong" },
      }),
    ).rejects.toThrow(ValidationError);

    const acked = await acknowledgeTestPush({
      ctx,
      input: { installationId, testNonce },
    });
    expect(acked.testAckedAt).not.toBeNull();
  });

  test("device-not-registered sender reports not-sent and only invalidates the token", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: "ExponentPushToken[dead]",
        configuration: iosReady,
      },
    });

    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        { sender: async () => ({ deviceNotRegistered: true }) },
      ),
    ).rejects.toThrow(PreconditionFailedError);

    const mine = await listMyDevices({ ctx });
    const device = mine.find((d) => d.installationId === installationId);
    expect(device?.tokenInvalidatedAt).not.toBeNull();
    expect(device?.readiness).toBe("unreachable");
    expect(device?.testSentAt).toBeNull();
  });

  test("acknowledgement arriving while delivery is pending is accepted", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });

    const { testNonce } = await sendTestPush(
      { ctx, input: { installationId } },
      {
        sender: async ({ nonce }) => {
          // Simulates the device acking before the send HTTP call returns.
          await acknowledgeTestPush({
            ctx,
            input: { installationId, testNonce: nonce },
          });
          return { deviceNotRegistered: false };
        },
      },
    );
    expect(testNonce).toBeTruthy();

    const device = (await listMyDevices({ ctx })).find(
      (d) => d.installationId === installationId,
    );
    expect(device).toBeDefined();
    expect(device?.testAckedAt).toEqual(expect.any(String));
    expect(device?.testSentAt).toEqual(expect.any(String));
  });

  test("overlapping test push is rejected while one is in flight; failure restores the old nonce", async () => {
    const installationId = `inst-${crypto.randomUUID()}`;
    await registerDevice({
      ctx,
      input: {
        installationId,
        expoPushToken: `ExponentPushToken[${crypto.randomUUID()}]`,
        configuration: iosReady,
      },
    });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = sendTestPush(
      { ctx, input: { installationId } },
      {
        sender: async () => {
          await gate;
          throw new Error("Expo push request failed: 503");
        },
      },
    );
    // Let the first send persist its pending nonce before racing it.
    await new Promise((r) => setTimeout(r, 50));

    await expect(
      sendTestPush(
        { ctx, input: { installationId } },
        { sender: async () => ({ deviceNotRegistered: false }) },
      ),
    ).rejects.toThrow(ConflictError);

    release();
    await expect(first).rejects.toThrow("503");

    const device = (await listMyDevices({ ctx })).find(
      (d) => d.installationId === installationId,
    );
    expect(device).toBeDefined();
    expect(device?.testSentAt).toBeNull();
  });

  test("mobile session returns grant identity and version gate", async () => {
    const current = await getOnCallMobileSession({
      ctx,
      input: { appVersion: "1.2.0" },
    });
    expect(current.workspace.id).toBe(String(workspaceId));
    expect(current.user.id).toBe(String(userId));
    expect(current.scopes).toContain("incidents:write");
    // Not below the policy minimum; the service applies the shared policy.
    expect(current.appUpdateRequired).toBe(isAppVersionTooOld("1.2.0"));
    expect(current.minimumSupportedAppVersion).toBe(
      MINIMUM_SUPPORTED_APP_VERSION,
    );

    const old = await getOnCallMobileSession({
      ctx,
      input: { appVersion: "0.9.0" },
    });
    expect(old.appUpdateRequired).toBe(isAppVersionTooOld("0.9.0"));
    expect(old.minimumSupportedAppVersion).toBe(MINIMUM_SUPPORTED_APP_VERSION);
  });
});

describe("deriveDeviceReadiness", () => {
  const base = {
    expoPushToken: "ExponentPushToken[x]",
    tokenInvalidatedAt: null,
    deviceConfiguration: iosReady,
  };

  test("ready when token + granted permissions are present", () => {
    expect(deriveDeviceReadiness(base)).toBe("ready");
  });

  test("unreachable when the token was invalidated", () => {
    expect(
      deriveDeviceReadiness({ ...base, tokenInvalidatedAt: new Date() }),
    ).toBe("unreachable");
  });

  test("setup_incomplete without a token or with denied permission", () => {
    expect(deriveDeviceReadiness({ ...base, expoPushToken: null })).toBe(
      "setup_incomplete",
    );
    expect(
      deriveDeviceReadiness({
        ...base,
        deviceConfiguration: {
          ...iosReady,
          notificationPermission: "denied",
        },
      }),
    ).toBe("setup_incomplete");
  });

  test("undetermined permission is setup_incomplete, never ready", () => {
    expect(
      deriveDeviceReadiness({
        ...base,
        deviceConfiguration: {
          ...iosReady,
          notificationPermission: "undetermined",
        },
      }),
    ).toBe("setup_incomplete");
  });

  test("limited for provisional permission or missing critical alerts", () => {
    expect(
      deriveDeviceReadiness({
        ...base,
        deviceConfiguration: {
          ...iosReady,
          notificationPermission: "provisional",
        },
      }),
    ).toBe("limited");
    expect(
      deriveDeviceReadiness({
        ...base,
        deviceConfiguration: { ...iosReady, criticalAlerts: "denied" },
      }),
    ).toBe("limited");
  });

  test("unknown when the stored configuration does not parse", () => {
    expect(deriveDeviceReadiness({ ...base, deviceConfiguration: null })).toBe(
      "unknown",
    );
    expect(
      deriveDeviceReadiness({ ...base, deviceConfiguration: { bogus: true } }),
    ).toBe("unknown");
  });
});
