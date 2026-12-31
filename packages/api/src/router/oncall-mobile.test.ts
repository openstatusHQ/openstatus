import { createHash, randomUUID } from "node:crypto";

import { and, db, eq, inArray } from "@openstatus/db";
import {
  auditLog,
  escalationPath,
  escalationRun,
  escalationRunEvent,
  oauthClient,
  oauthGrant,
  selectWorkspaceSchema,
  usersToWorkspaces,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { advanceRun } from "@openstatus/escalation";
import {
  commitEscalationStepTransition,
  createEscalationPath,
  loadEscalationRunForStep,
  triggerEscalation,
} from "@openstatus/services/escalation";
import {
  issuerFromEnv,
  mcpResource,
  onCallMobileResource,
} from "@openstatus/services/oauth";
import { TRPCError } from "@trpc/server";
import { NextRequest } from "next/server.js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { onCallMobileAppRouter } from "../oncall-mobile";
import { appRouter } from "../root";
import { createInnerTRPCContext, createTRPCContext } from "../trpc";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

let workspaceId: number;
let userId: number;
let mobileClientId: string;
let webClientId: string;
let mobileGrantId: number;
let mobileToken: string;
let escalationCtx: Parameters<typeof createEscalationPath>[0]["ctx"];
let otherMemberUserId: number | undefined;

const iosReady = {
  platform: "ios" as const,
  deviceName: "iPhone",
  appVersion: "1.2.0",
  osVersion: "18.0",
  notificationPermission: "granted" as const,
  criticalAlerts: "granted" as const,
  timeSensitive: true,
};

async function insertGrant(args: {
  clientId: string;
  token: string;
  scopes: string[];
  resource: string;
}): Promise<number> {
  const [row] = await db
    .insert(oauthGrant)
    .values({
      clientId: args.clientId,
      userId,
      workspaceId,
      scope: args.scopes as never,
      resource: args.resource,
      accessTokenHash: sha256(args.token),
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      refreshTokenHash: sha256(`refresh-${args.token}`),
      refreshTokenExpiresAt: new Date(Date.now() + 90 * 24 * 3_600_000),
    })
    .returning();
  if (!row) throw new Error("grant insert failed");
  return row.id;
}

/** Caller authenticated the way the real app is: bearer token, no cookies. */
async function bearerCaller(token?: string) {
  const req = new NextRequest("http://localhost:3000/api/trpc/oncall-mobile", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const ctx = await createTRPCContext({ req });
  return onCallMobileAppRouter.createCaller(ctx).onCallMobile;
}

/** Caller with a stubbed grant resolution (middleware-level tests). */
function stubCaller(
  grant: {
    grantId: number;
    userId: number;
    workspaceId: number;
    scopes: string[];
    mobile: boolean;
  } | null,
) {
  return onCallMobileAppRouter.createCaller(
    createInnerTRPCContext({
      session: null,
      resolveMobileGrant: async () => grant as never,
    }),
  ).onCallMobile;
}

type StubGrant = {
  grantId: number;
  userId: number;
  workspaceId: number;
  scopes: string[];
  /** RFC 8707 audience; the router only admits its own. */
  resource: string | null;
};

function stubGrant(overrides: Partial<StubGrant> = {}): StubGrant {
  return {
    grantId: mobileGrantId,
    userId,
    workspaceId,
    scopes: ["incidents:read", "incidents:write"],
    resource: onCallMobileResource(issuerFromEnv()),
    ...overrides,
  };
}

beforeAll(async () => {
  const fixture = await createTestWorkspace("team");
  workspaceId = fixture.workspace.id;
  userId = fixture.user.id;
  escalationCtx = {
    workspace: selectWorkspaceSchema.parse(fixture.workspace),
    actor: { type: "user", userId },
  };

  const suffix = randomUUID();
  mobileClientId = `oncall-mobile-test-${suffix}`;
  webClientId = `oncall-web-test-${suffix}`;
  await db.insert(oauthClient).values([
    {
      clientId: mobileClientId,
      name: "Oncall mobile test",
      redirectUris: ["https://example.com/mobile-cb"],
    },
    {
      clientId: webClientId,
      name: "Oncall web test",
      redirectUris: ["https://example.com/callback"],
    },
  ]);

  mobileToken = `os_oat_${randomUUID()}`;
  mobileGrantId = await insertGrant({
    clientId: mobileClientId,
    token: mobileToken,
    scopes: ["incidents:read", "incidents:write"],
    resource: onCallMobileResource(issuerFromEnv()),
  });
});

afterAll(async () => {
  if (otherMemberUserId != null) {
    await db
      .delete(usersToWorkspaces)
      .where(eq(usersToWorkspaces.userId, otherMemberUserId));
  }
  await db
    .delete(escalationRunEvent)
    .where(eq(escalationRunEvent.workspaceId, workspaceId));
  await db
    .delete(escalationRun)
    .where(eq(escalationRun.workspaceId, workspaceId));
  await db
    .delete(escalationPath)
    .where(eq(escalationPath.workspaceId, workspaceId));
  // Grants (and their devices, via cascade) hang off the clients.
  await db
    .delete(oauthClient)
    .where(inArray(oauthClient.clientId, [mobileClientId, webClientId]));
  await db
    .delete(auditLog)
    .where(
      and(
        eq(auditLog.workspaceId, workspaceId),
        inArray(auditLog.entityType, [
          "oncall_device",
          "escalation_path",
          "escalation_run",
        ]),
      ),
    );
});

describe("onCallMobile router shape", () => {
  test("exposes only onCallMobile procedures, absent from appRouter", () => {
    const paths = Object.keys(onCallMobileAppRouter._def.procedures);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((p) => p.startsWith("onCallMobile."))).toBe(true);
    expect(
      Object.keys(appRouter._def.procedures).filter((p) =>
        p.startsWith("onCallMobile."),
      ),
    ).toEqual([]);
  });

  test("v1 procedure list is the frozen contract", () => {
    const names = Object.keys(onCallMobileAppRouter._def.procedures)
      .map((p) => p.replace("onCallMobile.", ""))
      .sort();
    expect(names).toEqual([
      "acknowledgePage",
      "acknowledgeTestPush",
      "getPage",
      "getSession",
      "listMyDevices",
      "listPageEvents",
      "listPages",
      "registerDevice",
      "reportDeviceState",
      "resolvePage",
      "sendTestPush",
      "unregisterDevice",
    ]);
  });
});

describe("mobileProcedure auth", () => {
  test("rejects a request with no bearer token", async () => {
    await expect(
      (await bearerCaller()).getSession({ appVersion: "1.2.0" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  test("rejects a dashboard session with no token", async () => {
    const caller = onCallMobileAppRouter.createCaller(
      createInnerTRPCContext({
        session: { user: { id: String(userId) } },
      }),
    ).onCallMobile;
    await expect(
      caller.getSession({ appVersion: "1.2.0" }),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  test("rejects a non-access-token bearer credential", async () => {
    await expect(
      (await bearerCaller("os_regular_api_key")).getSession({
        appVersion: "1.2.0",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  test("rejects a grant issued for a different audience", async () => {
    await expect(
      stubCaller(
        stubGrant({ resource: mcpResource(issuerFromEnv()) }),
      ).getSession({
        appVersion: "1.2.0",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("rejects a legacy grant with no resource audience", async () => {
    await expect(
      stubCaller(stubGrant({ resource: null })).getSession({
        appVersion: "1.2.0",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("accepts a mobile grant and pins the grant workspace", async () => {
    const session = await stubCaller(stubGrant()).getSession({
      appVersion: "1.2.0",
    });
    expect(session.workspace.id).toBe(String(workspaceId));
    expect(session.user.id).toBe(String(userId));
  });
});

describe("onCallMobile procedures (real bearer token)", () => {
  test("v1 fixture inputs replay: register + list devices, token never returned", async () => {
    const caller = await bearerCaller(mobileToken);
    const installationId = `inst-${randomUUID()}`;
    const token = `ExponentPushToken[${randomUUID()}]`;

    const device = await caller.registerDevice({
      installationId,
      expoPushToken: token,
      configuration: iosReady,
    });
    expect(device.installationId).toBe(installationId);
    expect(device).not.toHaveProperty("expoPushToken");
    expect(JSON.stringify(device)).not.toContain(token);

    const devices = await caller.listMyDevices();
    expect(devices.map((d) => d.installationId)).toContain(installationId);
  });

  test("read-scoped grant cannot acknowledge a page", async () => {
    const caller = stubCaller(stubGrant({ scopes: ["incidents:read"] }));
    await expect(
      caller.acknowledgePage({ runId: 999_999 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("transition conflict returns the current page structurally; pagedMe is forced", async () => {
    const path = await createEscalationPath({
      ctx: escalationCtx,
      input: {
        name: "Mobile test path",
        definition: {
          schemaVersion: 1,
          timezone: "UTC",
          steps: [
            {
              type: "notify",
              targets: [{ type: "user", userId }],
              urgency: "high",
            },
            { type: "wait", duration: "5m" },
            { type: "end" },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx: escalationCtx,
      input: {
        pathId: path.id,
        title: "Mobile conflict page",
        severity: "critical",
      },
    });

    // Drive steps through the real writer chain so `notify_queued`
    // events carry whatever the interpreter records.
    const driveNotifyStep = async (runId: number, pathName: string) => {
      const loaded = await loadEscalationRunForStep({ runId });
      if (!loaded) throw new Error("run missing");
      const stepResult = await advanceRun(
        loaded.definitionSnapshot,
        loaded.state,
        {
          trigger: {
            title: loaded.title,
            summary: loaded.summary,
            severity: loaded.severity,
            attributes: {},
            triggeredAt: loaded.createdAt.toISOString(),
          },
          liveState: {
            severity: loaded.severity,
            liveAttributes: loaded.liveAttributes,
          },
          runStartedAt: loaded.createdAt.toISOString(),
          now: new Date(),
        },
      );
      const committed = await commitEscalationStepTransition({
        runId: loaded.id,
        workspaceId,
        pathName,
        expectedStepSeq: loaded.stepSeq,
        runTitle: loaded.title,
        runSummary: loaded.summary,
        runSeverity: loaded.severity,
        triggeredAt: loaded.createdAt.toISOString(),
        result: stepResult,
      });
      expect(committed.applied).toBe(true);
    };
    await driveNotifyStep(run.id, path.name);

    const caller = await bearerCaller(mobileToken);
    const acked = await caller.acknowledgePage({ runId: run.id });
    expect(acked.status).toBe("acknowledged");

    const err = await caller
      .acknowledgePage({ runId: run.id })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("PRECONDITION_FAILED");
    const cause = (err as TRPCError).cause as {
      currentPage?: { status: string };
    };
    expect(cause.currentPage?.status).toBe("acknowledged");

    // pagedMe: a second run paged only to another member must be
    // excluded — this pins the router's grant-user forwarding.
    const otherFixture = await createTestWorkspace("team");
    otherMemberUserId = otherFixture.user.id;
    await db.insert(usersToWorkspaces).values({
      userId: otherMemberUserId,
      workspaceId,
      role: "member",
    });
    const otherPath = await createEscalationPath({
      ctx: escalationCtx,
      input: {
        name: "Mobile other-user path",
        definition: {
          schemaVersion: 1,
          timezone: "UTC",
          steps: [
            {
              type: "notify",
              targets: [{ type: "user", userId: otherMemberUserId }],
              urgency: "high",
            },
            { type: "wait", duration: "5m" },
            { type: "end" },
          ],
        },
      },
    });
    const otherRun = await triggerEscalation({
      ctx: escalationCtx,
      input: {
        pathId: otherPath.id,
        title: "Paged to another user",
        severity: "critical",
      },
    });
    await driveNotifyStep(otherRun.run.id, otherPath.name);

    const paged = await caller.listPages({ pagedMe: true });
    expect(paged.data.map((r) => r.id)).toContain(run.id);
    expect(paged.data.map((r) => r.id)).not.toContain(otherRun.run.id);

    const all = await caller.listPages({});
    expect(all.data.map((r) => r.id)).toContain(otherRun.run.id);

    const page = await caller.getPage({ runId: run.id });
    expect(page.page.status).toBe("acknowledged");
    expect(page.events.length).toBeGreaterThan(0);
  });
});
