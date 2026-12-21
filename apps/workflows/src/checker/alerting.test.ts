import { db, eq, inArray } from "@openstatus/db";
import {
  notification,
  notificationTrigger,
  notificationsToMonitors,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createNotification,
  createTestWorkspace,
  linkNotificationToMonitor,
} from "@openstatus/db/src/test/factories";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";

import { stubPublishAuditLog } from "../test/stub-audit-log";
import { triggerNotifications } from "./alerting";
import { providerToFunction } from "./utils";

// Stub the methods on the real singletons that alerting.ts reads at call time. Stubbing per-test resolves them to no-op
// to avoid real HTTP / Tinybird calls and gives a fresh call count each test.
type AnyStub = MockInstance;
let stubs: AnyStub[] = [];

const stubSend = (
  provider: "email" | "slack" | "discord",
  verb: "sendAlert" | "sendRecovery" | "sendDegraded",
): AnyStub => {
  const s = vi
    .spyOn(providerToFunction[provider], verb)
    .mockImplementation(() => Promise.resolve());
  stubs.push(s);
  return s;
};

let mockEmailSendAlert: AnyStub;
let mockEmailSendRecovery: AnyStub;
let mockEmailSendDegraded: AnyStub;
let mockSlackSendAlert: AnyStub;
let mockSlackSendRecovery: AnyStub;
let mockDiscordSendAlert: AnyStub;
let mockDiscordSendRecovery: AnyStub;

// Own workspace + monitors: asserting on "how many notifications fired for this
// monitor" only holds if no other suite can attach one.
// Unique cronTimestamp per test avoids unique-constraint conflicts.
let workspaceId: number;
let emailMonitorId: number;
let emailNotificationId: number;
let noNotifMonitorId: number;

beforeEach(() => {
  stubs = [];
  stubs.push(stubPublishAuditLog());
  mockEmailSendAlert = stubSend("email", "sendAlert");
  mockEmailSendRecovery = stubSend("email", "sendRecovery");
  mockEmailSendDegraded = stubSend("email", "sendDegraded");
  mockSlackSendAlert = stubSend("slack", "sendAlert");
  mockSlackSendRecovery = stubSend("slack", "sendRecovery");
  stubSend("slack", "sendDegraded");
  mockDiscordSendAlert = stubSend("discord", "sendAlert");
  mockDiscordSendRecovery = stubSend("discord", "sendRecovery");
  stubSend("discord", "sendDegraded");
});

afterEach(() => {
  for (const s of stubs) s.mockRestore();
  stubs = [];
});

beforeAll(async () => {
  const { workspace } = await createTestWorkspace();
  workspaceId = workspace.id;
  emailMonitorId = (await createMonitor(workspaceId)).id;
  noNotifMonitorId = (await createMonitor(workspaceId)).id;
  emailNotificationId = (
    await createNotification(workspaceId, {
      name: "sample test notification",
      provider: "email",
      data: JSON.stringify({ email: "ping@openstatus.dev" }),
    })
  ).id;
  await linkNotificationToMonitor(emailNotificationId, emailMonitorId);
});

await describe("triggerNotifications", async () => {
  test("should send alert notification and return triggered list", async () => {
    const cronTimestamp = 9000001;

    const result = await triggerNotifications({
      monitorId: String(emailMonitorId),
      statusCode: 500,
      message: "Internal Server Error",
      notifType: "alert",
      cronTimestamp,
      incidentId: undefined,
      regions: ["ams"],
      latency: 1500,
    });

    expect(mockEmailSendAlert).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      notificationId: emailNotificationId,
      provider: "email",
    });
  });

  test("should send recovery notification and return triggered list", async () => {
    const cronTimestamp = 9000002;

    const result = await triggerNotifications({
      monitorId: String(emailMonitorId),
      statusCode: 200,
      notifType: "recovery",
      cronTimestamp,
      regions: ["ams"],
    });

    expect(mockEmailSendRecovery).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      notificationId: emailNotificationId,
      provider: "email",
    });
  });

  test("should send degraded notification and return triggered list", async () => {
    const cronTimestamp = 9000003;

    const result = await triggerNotifications({
      monitorId: String(emailMonitorId),
      statusCode: 200,
      notifType: "degraded",
      cronTimestamp,
      latency: 5000,
      regions: ["ams"],
    });

    expect(mockEmailSendDegraded).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      notificationId: emailNotificationId,
      provider: "email",
    });
  });

  test("should return empty list when monitor has no notifications", async () => {
    const cronTimestamp = 9000004;

    // Monitor 2 has no notifications linked in seed data
    const result = await triggerNotifications({
      monitorId: String(noNotifMonitorId),
      statusCode: 500,
      notifType: "alert",
      cronTimestamp,
    });

    expect(mockEmailSendAlert).toHaveBeenCalledTimes(0);
    expect(result).toHaveLength(0);
  });

  test("should skip duplicate notification trigger for same cronTimestamp", async () => {
    const cronTimestamp = 9000005;

    const first = await triggerNotifications({
      monitorId: String(emailMonitorId),
      statusCode: 500,
      notifType: "alert",
      cronTimestamp,
    });

    expect(first).toHaveLength(1);
    expect(mockEmailSendAlert).toHaveBeenCalledTimes(1);

    // Same cronTimestamp should be skipped due to unique constraint
    const second = await triggerNotifications({
      monitorId: String(emailMonitorId),
      statusCode: 500,
      notifType: "alert",
      cronTimestamp,
    });

    // still only the first call — the duplicate was skipped
    expect(mockEmailSendAlert).toHaveBeenCalledTimes(1);
    expect(second).toHaveLength(0);
  });
});

describe("triggerNotifications with multiple providers", () => {
  const testNotificationIds: number[] = [];

  let testMonitorId: number;

  beforeAll(async () => {
    testMonitorId = (await createMonitor(workspaceId)).id;
  });

  afterAll(async () => {
    // Clean up notification triggers
    await db
      .delete(notificationTrigger)
      .where(eq(notificationTrigger.monitorId, testMonitorId))
      .run();

    // Clean up notification-to-monitor links
    await db
      .delete(notificationsToMonitors)
      .where(eq(notificationsToMonitors.monitorId, testMonitorId))
      .run();

    // Clean up test notifications
    if (testNotificationIds.length > 0) {
      await db
        .delete(notification)
        .where(inArray(notification.id, testNotificationIds))
        .run();
    }
  });

  test("should trigger all linked providers and return each in the result", async () => {
    // Create slack notification
    const [slackNotif] = await db
      .insert(notification)
      .values({
        name: "test-slack",
        provider: "slack",
        data: '{"slack":"https://hooks.slack.com/test"}',
        workspaceId,
      })
      .returning();

    // Create discord notification
    const [discordNotif] = await db
      .insert(notification)
      .values({
        name: "test-discord",
        provider: "discord",
        data: '{"discord":"https://discord.com/api/webhooks/test"}',
        workspaceId,
      })
      .returning();

    testNotificationIds.push(slackNotif.id, discordNotif.id);

    // Link both to monitor 3
    await db
      .insert(notificationsToMonitors)
      .values([
        { monitorId: testMonitorId, notificationId: slackNotif.id },
        { monitorId: testMonitorId, notificationId: discordNotif.id },
      ])
      .run();

    const cronTimestamp = 9100001;

    const result = await triggerNotifications({
      monitorId: String(testMonitorId),
      statusCode: 500,
      message: "Server Error",
      notifType: "alert",
      cronTimestamp,
      regions: ["ams"],
    });

    expect(mockSlackSendAlert).toHaveBeenCalledTimes(1);
    expect(mockDiscordSendAlert).toHaveBeenCalledTimes(1);
    expect(mockEmailSendAlert).toHaveBeenCalledTimes(0);

    expect(result).toHaveLength(2);
    expect(result).toContainEqual({
      notificationId: slackNotif.id,
      provider: "slack",
    });
    expect(result).toContainEqual({
      notificationId: discordNotif.id,
      provider: "discord",
    });
  });

  test("should trigger recovery on all linked providers", async () => {
    const cronTimestamp = 9100002;

    const result = await triggerNotifications({
      monitorId: String(testMonitorId),
      statusCode: 200,
      notifType: "recovery",
      cronTimestamp,
      regions: ["ams"],
    });

    expect(mockSlackSendRecovery).toHaveBeenCalledTimes(1);
    expect(mockDiscordSendRecovery).toHaveBeenCalledTimes(1);

    expect(result).toHaveLength(2);
    const providers = result.map((r) => r.provider).sort();
    expect(providers).toEqual(["discord", "slack"]);
  });

  test("sends to every channel before writing the audit log", async () => {
    const { id: monitorId } = await createMonitor(workspaceId);
    for (const provider of ["slack", "discord"] as const) {
      const { id } = await createNotification(workspaceId, {
        provider,
        data: JSON.stringify({ [provider]: "https://example.com/hook" }),
      });
      await linkNotificationToMonitor(id, monitorId);
    }
    const calls: string[] = [];
    mockSlackSendAlert.mockImplementation(async () => {
      calls.push("slack");
    });
    mockDiscordSendAlert.mockImplementation(async () => {
      calls.push("discord");
    });
    stubs.push(
      stubPublishAuditLog(() => {
        calls.push("audit");
        return Promise.reject(new Error("tinybird down"));
      }),
    );

    const result = await triggerNotifications({
      monitorId: String(monitorId),
      notifType: "alert",
      cronTimestamp: 9100003,
    });

    expect(result).toHaveLength(2);
    expect(calls.slice(0, 2).sort()).toEqual(["discord", "slack"]);
    expect(calls.slice(2)).toEqual(["audit", "audit"]);
  });
});
