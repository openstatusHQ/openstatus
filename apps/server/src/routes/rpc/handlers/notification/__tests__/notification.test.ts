import { db, eq } from "@openstatus/db";
import {
  monitor,
  notification,
  notificationsToMonitors,
  workspace,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createNotification,
  createTestWorkspace,
  createWorkspace,
} from "@openstatus/db/src/test/factories";
import { TestEmailRateLimitError } from "@openstatus/notification-emails";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { app } from "../../../../../index";

const sendEmailTest = vi.hoisted(() => vi.fn());
vi.mock("@openstatus/notification-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/notification-emails")>()),
  sendTest: sendEmailTest,
}));

const sendProviderTest = vi.hoisted(() => vi.fn());
vi.mock("@openstatus/notification-bird-whatsapp", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendTest: sendProviderTest,
}));
vi.mock("@openstatus/notification-google-chat", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendTest: sendProviderTest,
}));
vi.mock("@openstatus/notification-opsgenie", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendTest: sendProviderTest,
}));
vi.mock("@openstatus/notification-pagerduty", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendTest: sendProviderTest,
}));
vi.mock("@openstatus/notification-telegram", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendTest: sendProviderTest,
}));

/**
 * Helper to make ConnectRPC requests using the Connect protocol (JSON).
 * Connect uses POST with JSON body at /rpc/<service>/<method>
 */
async function connectRequest(
  method: string,
  body: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return app.request(
    `/rpc/openstatus.notification.v1.NotificationService/${method}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    },
  );
}

const TEST_PREFIX = "rpc-notification-test";
let testNotificationId: number;
let testNotificationToDeleteId: number;
let testNotificationToUpdateId: number;

// A second, free-plan workspace: used both for cross-workspace isolation
// assertions and for the plan-limit rejections. Private to this suite because
// sibling suites assert the seeded free workspace owns nothing.
let OTHER_WORKSPACE_ID: number;

beforeAll(async () => {
  OTHER_WORKSPACE_ID = (await createTestWorkspace({ plan: "free" })).workspace
    .id;
  // Clean up any existing test data
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-main`));
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-to-update`));

  // Create test notification (email type)
  const notificationRecord = await db
    .insert(notification)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-main`,
      provider: "email",
      data: JSON.stringify({ email: "test@example.com" }),
    })
    .returning()
    .get();
  testNotificationId = notificationRecord.id;

  // Create monitor association
  await db.insert(notificationsToMonitors).values({
    notificationId: notificationRecord.id,
    monitorId: 1, // Use seeded monitor
  });

  // Create notification to delete
  const deleteRecord = await db
    .insert(notification)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-to-delete`,
      provider: "discord",
      data: JSON.stringify({
        discord: "https://discord.com/api/webhooks/test",
      }),
    })
    .returning()
    .get();
  testNotificationToDeleteId = deleteRecord.id;

  // Create notification to update
  const updateRecord = await db
    .insert(notification)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-to-update`,
      provider: "slack",
      data: JSON.stringify({ slack: "https://hooks.slack.com/services/test" }),
    })
    .returning()
    .get();
  testNotificationToUpdateId = updateRecord.id;

  await db.insert(notificationsToMonitors).values({
    notificationId: updateRecord.id,
    monitorId: 1,
  });
});

afterAll(async () => {
  // Clean up associations
  await db
    .delete(notificationsToMonitors)
    .where(eq(notificationsToMonitors.notificationId, testNotificationId));
  await db
    .delete(notificationsToMonitors)
    .where(
      eq(notificationsToMonitors.notificationId, testNotificationToUpdateId),
    );

  // Clean up notifications
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-main`));
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(notification)
    .where(eq(notification.name, `${TEST_PREFIX}-to-update`));
});

describe("NotificationService.CreateNotification", () => {
  test("creates a new email notification", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-created-email`,
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: {
          email: {
            email: "created@example.com",
          },
        },
        monitorIds: ["1"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notification");
    expect(data.notification.name).toBe(`${TEST_PREFIX}-created-email`);
    expect(data.notification.provider).toBe("NOTIFICATION_PROVIDER_EMAIL");
    expect(data.notification.monitorIds).toContain("1");

    // Clean up
    await db
      .delete(notificationsToMonitors)
      .where(
        eq(
          notificationsToMonitors.notificationId,
          Number(data.notification.id),
        ),
      );
    await db
      .delete(notification)
      .where(eq(notification.id, Number(data.notification.id)));
  });

  test("creates a new discord notification", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-created-discord`,
        provider: "NOTIFICATION_PROVIDER_DISCORD",
        data: {
          discord: {
            webhookUrl: "https://discord.com/api/webhooks/123/abc",
          },
        },
        monitorIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notification");
    expect(data.notification.name).toBe(`${TEST_PREFIX}-created-discord`);
    expect(data.notification.provider).toBe("NOTIFICATION_PROVIDER_DISCORD");

    // Clean up
    await db
      .delete(notification)
      .where(eq(notification.id, Number(data.notification.id)));
  });

  test("creates a new slack notification", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-created-slack`,
        provider: "NOTIFICATION_PROVIDER_SLACK",
        data: {
          slack: {
            webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
          },
        },
        monitorIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notification");
    expect(data.notification.provider).toBe("NOTIFICATION_PROVIDER_SLACK");

    // Clean up
    await db
      .delete(notification)
      .where(eq(notification.id, Number(data.notification.id)));
  });

  test("creates notification with multiple monitors", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-multi-monitor`,
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: {
          email: {
            email: "multi@example.com",
          },
        },
        monitorIds: ["1"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.notification.monitorIds).toContain("1");

    // Clean up
    await db
      .delete(notificationsToMonitors)
      .where(
        eq(
          notificationsToMonitors.notificationId,
          Number(data.notification.id),
        ),
      );
    await db
      .delete(notification)
      .where(eq(notification.id, Number(data.notification.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreateNotification", {
      name: "Unauthorized test",
      provider: "NOTIFICATION_PROVIDER_EMAIL",
      data: {
        email: {
          email: "test@example.com",
        },
      },
      monitorIds: [],
    });

    expect(res.status).toBe(401);
  });

  test("returns error for invalid monitor ID", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-invalid-monitor`,
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: {
          email: {
            email: "test@example.com",
          },
        },
        monitorIds: ["99999"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error for unspecified provider", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-no-provider`,
        provider: "NOTIFICATION_PROVIDER_UNSPECIFIED",
        data: {},
        monitorIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("NotificationService.GetNotification", () => {
  test("returns notification with monitor IDs", async () => {
    const res = await connectRequest(
      "GetNotification",
      { id: String(testNotificationId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notification");
    expect(data.notification.id).toBe(String(testNotificationId));
    expect(data.notification.name).toBe(`${TEST_PREFIX}-main`);
    expect(data.notification.provider).toBe("NOTIFICATION_PROVIDER_EMAIL");
    expect(data.notification.monitorIds).toContain("1");
    expect(data.notification).toHaveProperty("createdAt");
    expect(data.notification).toHaveProperty("updatedAt");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetNotification", {
      id: String(testNotificationId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent notification", async () => {
    const res = await connectRequest(
      "GetNotification",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for notification in different workspace", async () => {
    // Create notification in workspace 2
    const otherRecord = await db
      .insert(notification)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-other-workspace`,
        provider: "email",
        data: JSON.stringify({ email: "other@example.com" }),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetNotification",
        { id: String(otherRecord.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(notification).where(eq(notification.id, otherRecord.id));
    }
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "GetNotification",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("NotificationService ids", () => {
  // `Number` reads each of these as a row: 0, 1000 and 16.
  test.each([" ", "1e3", "0x10"])("rejects the id %j", async (id) => {
    for (const method of ["GetNotification", "DeleteNotification"]) {
      const res = await connectRequest(
        method,
        { id },
        { "x-openstatus-key": "1" },
      );
      expect((await res.json()).code).toBe("invalid_argument");
    }
  });

  test("rejects a monitor id that is not decimal", async () => {
    const res = await connectRequest(
      "CreateNotification",
      {
        name: `${TEST_PREFIX}-loose-monitor-id`,
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: { email: { email: "test@example.com" } },
        monitorIds: ["1e3"],
      },
      { "x-openstatus-key": "1" },
    );
    expect((await res.json()).code).toBe("invalid_argument");
  });
});

describe("NotificationService.ListNotifications", () => {
  test("returns notifications for authenticated workspace", async () => {
    const res = await connectRequest(
      "ListNotifications",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notifications");
    expect(Array.isArray(data.notifications)).toBe(true);
    expect(data).toHaveProperty("totalSize");
  });

  test("returns notifications with correct summary structure", async () => {
    const res = await connectRequest(
      "ListNotifications",
      { limit: 100 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const record = data.notifications?.find(
      (n: { id: string }) => n.id === String(testNotificationId),
    );

    expect(record).toBeDefined();
    expect(record.name).toBe(`${TEST_PREFIX}-main`);
    expect(record.provider).toBe("NOTIFICATION_PROVIDER_EMAIL");
    expect(record).toHaveProperty("monitorCount");
    expect(record).toHaveProperty("createdAt");
    expect(record).toHaveProperty("updatedAt");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListNotifications", {});

    expect(res.status).toBe(401);
  });

  test("respects limit parameter", async () => {
    const res = await connectRequest(
      "ListNotifications",
      { limit: 1 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.notifications?.length || 0).toBeLessThanOrEqual(1);
  });

  test("respects offset parameter", async () => {
    // Isolate in a dedicated workspace so concurrent notification
    // inserts/deletes on the seeded workspace can't shift the pagination
    // window mid-test. In dev/test the `x-openstatus-key` header is the
    // workspace id.
    const ws = await createWorkspace();
    const key = String(ws.id);
    await createNotification(ws.id);
    await createNotification(ws.id);

    try {
      const res1 = await connectRequest(
        "ListNotifications",
        { limit: 1, offset: 0 },
        { "x-openstatus-key": key },
      );
      const res2 = await connectRequest(
        "ListNotifications",
        { limit: 1, offset: 1 },
        { "x-openstatus-key": key },
      );
      const data1 = await res1.json();
      const data2 = await res2.json();

      expect(data1.totalSize).toBe(2);
      expect(data1.notifications).toHaveLength(1);
      expect(data2.notifications).toHaveLength(1);
      expect(data1.notifications[0].id).not.toBe(data2.notifications[0].id);
    } finally {
      await db.delete(notification).where(eq(notification.workspaceId, ws.id));
      await db.delete(workspace).where(eq(workspace.id, ws.id));
    }
  });

  test("only returns notifications for authenticated workspace", async () => {
    // Create notification in workspace 2
    const otherRecord = await db
      .insert(notification)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-other-workspace-list`,
        provider: "email",
        data: JSON.stringify({ email: "other@example.com" }),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListNotifications",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const recordIds = (data.notifications || []).map(
        (n: { id: string }) => n.id,
      );

      expect(recordIds).not.toContain(String(otherRecord.id));
    } finally {
      await db.delete(notification).where(eq(notification.id, otherRecord.id));
    }
  });
});

describe("NotificationService.UpdateNotification", () => {
  test("updates notification name", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        name: `${TEST_PREFIX}-updated-name`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("notification");
    expect(data.notification.name).toBe(`${TEST_PREFIX}-updated-name`);

    // Restore original name
    await db
      .update(notification)
      .set({ name: `${TEST_PREFIX}-to-update` })
      .where(eq(notification.id, testNotificationToUpdateId));
  });

  test("updates monitor associations", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        monitorIds: ["1"],
        updateMonitorIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.notification.monitorIds).toContain("1");
  });

  test("clears monitor associations with empty array", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        monitorIds: [],
        updateMonitorIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const monitorIds = data.notification.monitorIds ?? [];
    expect(monitorIds).toHaveLength(0);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateNotification", {
      id: String(testNotificationToUpdateId),
      name: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent notification", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      { id: "99999", name: "Non-existent update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      { id: "", name: "Empty ID update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for notification in different workspace", async () => {
    // Create notification in workspace 2
    const otherRecord = await db
      .insert(notification)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-other-workspace-update`,
        provider: "email",
        data: JSON.stringify({ email: "other@example.com" }),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateNotification",
        { id: String(otherRecord.id), name: "Should not update" },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(notification).where(eq(notification.id, otherRecord.id));
    }
  });

  test("returns error for invalid monitor ID on update", async () => {
    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        monitorIds: ["99999"],
        updateMonitorIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("name-only update preserves monitor associations", async () => {
    const beforeAssociations = await db
      .select()
      .from(notificationsToMonitors)
      .where(
        eq(notificationsToMonitors.notificationId, testNotificationToUpdateId),
      )
      .all();

    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        name: `${TEST_PREFIX}-name-only`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(notificationsToMonitors)
      .where(
        eq(notificationsToMonitors.notificationId, testNotificationToUpdateId),
      )
      .all();

    expect(afterAssociations).toEqual(beforeAssociations);

    // Restore name
    await db
      .update(notification)
      .set({ name: `${TEST_PREFIX}-to-update` })
      .where(eq(notification.id, testNotificationToUpdateId));
  });

  test("monitorIds ignored when updateMonitorIds is not set", async () => {
    const beforeAssociations = await db
      .select()
      .from(notificationsToMonitors)
      .where(
        eq(notificationsToMonitors.notificationId, testNotificationToUpdateId),
      )
      .all();

    const res = await connectRequest(
      "UpdateNotification",
      {
        id: String(testNotificationToUpdateId),
        monitorIds: ["99999"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(notificationsToMonitors)
      .where(
        eq(notificationsToMonitors.notificationId, testNotificationToUpdateId),
      )
      .all();

    expect(afterAssociations).toEqual(beforeAssociations);
  });
});

describe("NotificationService.DeleteNotification", () => {
  test("successfully deletes existing notification", async () => {
    const res = await connectRequest(
      "DeleteNotification",
      { id: String(testNotificationToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(notification)
      .where(eq(notification.id, testNotificationToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteNotification", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent notification", async () => {
    const res = await connectRequest(
      "DeleteNotification",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "DeleteNotification",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for notification in different workspace", async () => {
    // Create notification in workspace 2
    const otherRecord = await db
      .insert(notification)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-other-workspace-delete`,
        provider: "email",
        data: JSON.stringify({ email: "other@example.com" }),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "DeleteNotification",
        { id: String(otherRecord.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);

      // Verify it wasn't deleted
      const stillExists = await db
        .select()
        .from(notification)
        .where(eq(notification.id, otherRecord.id))
        .get();
      expect(stillExists).toBeDefined();
    } finally {
      await db.delete(notification).where(eq(notification.id, otherRecord.id));
    }
  });
});

describe("NotificationService.CheckNotificationLimit", () => {
  test("returns limit information for authenticated workspace", async () => {
    const res = await connectRequest(
      "CheckNotificationLimit",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 JSON omits fields with default values (false, 0)
    // So we check that the response is valid and contains expected types
    // when the values are non-default
    const limitReached = data.limitReached ?? false;
    const currentCount = data.currentCount ?? 0;
    const maxCount = data.maxCount ?? 0;

    expect(typeof limitReached).toBe("boolean");
    expect(typeof currentCount).toBe("number");
    expect(typeof maxCount).toBe("number");
    expect(currentCount).toBeGreaterThanOrEqual(0);
    expect(maxCount).toBeGreaterThanOrEqual(0);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CheckNotificationLimit", {});

    expect(res.status).toBe(401);
  });
});

describe("NotificationService.SendTestNotification", () => {
  // Note: These tests verify error handling since we can't actually send
  // real notifications in tests without mocking external services

  test("sends a test email to the given address for the caller's workspace", async () => {
    sendEmailTest.mockReset().mockResolvedValue(undefined);
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: { email: { email: "test@example.com" } },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(sendEmailTest).toHaveBeenCalledWith({
      email: "test@example.com",
      workspaceId: 1,
    });
  });

  test("returns 429 when the workspace hit the test email limit", async () => {
    sendEmailTest.mockReset().mockRejectedValue(new TestEmailRateLimitError());
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_EMAIL",
        data: { email: { email: "test@example.com" } },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("error-reason")).toBe(
      "TEST_NOTIFICATION_RATE_LIMITED",
    );
    expect((await res.json()).message).toContain("per hour");
  });

  test.each([
    ["TELEGRAM", { telegram: { chatId: "123456789" } }],
    ["WHATSAPP", { whatsapp: { phoneNumber: "+33623456789" } }],
    ["GOOGLE_CHAT", { googleChat: { webhookUrl: "https://example.com" } }],
    ["PAGERDUTY", { pagerduty: { integrationKey: "wrong-key" } }],
    [
      "OPSGENIE",
      { opsgenie: { apiKey: "wrong-key", region: "OPSGENIE_REGION_US" } },
    ],
  ])("fails when %s does not accept the test", async (provider, data) => {
    sendProviderTest.mockReset().mockResolvedValue(false);
    const res = await connectRequest(
      "SendTestNotification",
      { provider: `NOTIFICATION_PROVIDER_${provider}`, data },
      { "x-openstatus-key": "1" },
    );

    expect(sendProviderTest).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(500);
    expect(res.headers.get("error-reason")).toBe("TEST_NOTIFICATION_FAILED");
  });

  test("rejects a plan-gated provider on the free plan before sending", async () => {
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_PAGERDUTY",
        data: { pagerduty: { integrationKey: "free-plan-key" } },
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(429);
    const data = await res.json();
    expect(data.message).toContain("pagerduty");
  });

  test("returns limit error for deprecated SMS provider", async () => {
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_SMS",
        data: {
          sms: {
            phoneNumber: "+1234567890",
          },
        },
      },
      { "x-openstatus-key": "1" },
    );

    // sms is off on every plan, so the gate fires before the provider check
    expect(res.status).toBe(429);
    const data = await res.json();
    expect(data.message).toContain("sms");
  });

  test("returns error when no data provided", async () => {
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_DISCORD",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when data doesn't match provider", async () => {
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_DISCORD",
        data: {
          email: {
            email: "test@example.com",
          },
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Expected discord data");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("SendTestNotification", {
      provider: "NOTIFICATION_PROVIDER_EMAIL",
      data: {
        email: {
          email: "test@example.com",
        },
      },
    });

    expect(res.status).toBe(401);
  });

  test("returns error for unspecified provider", async () => {
    const res = await connectRequest(
      "SendTestNotification",
      {
        provider: "NOTIFICATION_PROVIDER_UNSPECIFIED",
        data: {},
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("NotificationService monitor errors", () => {
  test("names the one monitor that is not usable", async () => {
    const foreign = await createMonitor(OTHER_WORKSPACE_ID);
    try {
      const res = await connectRequest(
        "CreateNotification",
        {
          name: `${TEST_PREFIX}-foreign-monitor`,
          provider: "NOTIFICATION_PROVIDER_DISCORD",
          data: {
            discord: { webhookUrl: "https://discord.com/api/webhooks/1/a" },
          },
          monitorIds: ["1", String(foreign.id)],
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
      expect(res.headers.get("error-reason")).toBe("MONITOR_NOT_FOUND");
      expect(res.headers.get("error-monitor-id")).toBe(String(foreign.id));
    } finally {
      await db.delete(monitor).where(eq(monitor.id, foreign.id));
    }
  });
});
