import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { COLORS } from "@openstatus/notification-base";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";

import {
  buildAlertBlocks,
  buildDegradedBlocks,
  buildRecoveryBlocks,
  escapeSlackText,
} from "./blocks";
import {
  sendAlert,
  sendDegraded,
  sendRecovery,
  sendTestSlackMessage,
} from "./index";

describe("Slack Notifications", () => {
  let fetchMock: MockInstance;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 200 })),
      );
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  const createMockMonitor = () => ({
    id: "monitor-1",
    name: "API Health Check",
    url: "https://api.example.com/health",
    jobType: "http" as const,
    periodicity: "5m" as const,
    status: "active" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    region: "us-east-1",
  });

  const createMockNotification = () => ({
    id: 1,
    name: "Slack Notification",
    provider: "slack",
    workspaceId: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    data: '{"slack":"https://hooks.slack.com/services/url"}',
  });

  test("Send Alert", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendAlert({
      // @ts-expect-error
      monitor,
      notification,
      statusCode: 500,
      message: "Something went wrong",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    expect(callArgs[0]).toBe("https://hooks.slack.com/services/url");
    expect(callArgs[1].method).toBe("POST");

    const body = JSON.parse(callArgs[1].body);
    expect(body.attachments).toBeDefined();
    expect(body.attachments[0].color).toBe(COLORS.red);
    expect(body.attachments[0].blocks).toBeDefined();
    expect(body.attachments[0].blocks.length).toBeGreaterThan(0);
    expect(body.attachments[0].blocks[0].text.text).toContain("is failing");
  });

  test("Send Alert without statusCode", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendAlert({
      // @ts-expect-error
      monitor,
      notification,
      message: "Connection timeout",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    const body = JSON.parse(callArgs[1].body);
    expect(body.attachments[0].color).toBe(COLORS.red);
    expect(body.attachments[0].blocks[3].fields[0].text).toContain("Unknown");
  });

  test("Send Recovery", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendRecovery({
      // @ts-expect-error
      monitor,
      notification,
      statusCode: 200,
      message: "Service recovered",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    const body = JSON.parse(callArgs[1].body);
    expect(body.attachments).toBeDefined();
    expect(body.attachments[0].color).toBe(COLORS.green);
    expect(body.attachments[0].blocks[0].text.text).toContain("is recovered");
  });

  test("Send Degraded", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendDegraded({
      // @ts-expect-error
      monitor,
      notification,
      statusCode: 503,
      message: "Service degraded",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    const body = JSON.parse(callArgs[1].body);
    expect(body.attachments).toBeDefined();
    expect(body.attachments[0].color).toBe(COLORS.yellow);
    expect(body.attachments[0].blocks[0].text.text).toContain("is degraded");
  });

  test("Send Test Slack Message", async () => {
    const webhookUrl = "https://hooks.slack.com/services/test/url";

    await sendTestSlackMessage(webhookUrl);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    expect(callArgs[0]).toBe(webhookUrl);

    const body = JSON.parse(callArgs[1].body);
    expect(body.attachments[0].blocks[0].text.text).toContain(
      "Test Notification",
    );
  });

  test("Send Test Slack Message throws error on empty webhookUrl", async () => {
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.reject(new Error("Network error")));

    await expect(sendTestSlackMessage("")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  test("Handle fetch error gracefully", async () => {
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.reject(new Error("Network error")));

    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await expect(
      sendAlert({
        // @ts-expect-error
        monitor,
        notification,
        statusCode: 500,
        message: "Error",
        cronTimestamp: Date.now(),
      }),
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Slack title limits", () => {
  for (const [build, suffix] of [
    [buildAlertBlocks, " is failing"],
    [buildRecoveryBlocks, " is recovered"],
    [buildDegradedBlocks, " is degraded"],
  ] as const) {
    test(`${build.name} keeps the status and complete characters within 150 characters`, () => {
      for (const monitorName of [
        "API Health",
        "A".repeat(150 - suffix.length),
        "A".repeat(255),
        "A & <B>",
        "&<>".repeat(20),
        "&<>".repeat(85),
        "\u{1F680}".repeat(127),
        `A${"\u{1F680}".repeat(127)}`,
      ]) {
        const data = Object.freeze({
          monitorName,
          monitorUrl: "https://example.com/health",
          monitorJobType: "http",
          statusCodeFormatted: "503 Service Unavailable",
          errorMessage: "Connection timeout",
          timestampFormatted: "Sep 9, 2026 at 00:00 UTC",
          regionsDisplay: "iad",
          latencyDisplay: "100ms",
          dashboardUrl: "https://app.openstatus.dev/monitors/1",
        });
        const header = build(data).find((block) => block.type === "header");
        if (header?.type !== "header") throw new Error("Missing Slack header");
        const title = header.text.text;
        expect(title.length).toBeLessThanOrEqual(150);
        expect(title.endsWith(suffix)).toBe(true);
        const name = title.slice(0, -suffix.length);
        expect(name).not.toMatch(/&(?!amp;|lt;|gt;)/);
        expect(name.isWellFormed()).toBe(true);
        const decoded = name
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&");
        expect(decoded.length).toBeGreaterThan(0);
        expect(monitorName.startsWith(decoded)).toBe(true);
        if (escapeSlackText(monitorName).length <= 150 - suffix.length) {
          expect(decoded).toBe(monitorName);
        }
        expect(data.monitorName).toBe(monitorName);
      }
    });
  }
});

describe("Slack error message limit", () => {
  const errorText = (errorMessage: string) => {
    const block = buildAlertBlocks({
      monitorName: "API Health",
      monitorUrl: "https://example.com/health",
      monitorJobType: "http",
      statusCodeFormatted: "Unknown",
      errorMessage,
      timestampFormatted: "Sep 9, 2026 at 00:00 UTC",
      regionsDisplay: "iad",
      latencyDisplay: "N/A",
      dashboardUrl: "https://app.openstatus.dev/monitors/1",
    }).find(
      (item) =>
        item.type === "section" && item.text?.text.startsWith("*Error*"),
    );
    if (block?.type !== "section") throw new Error("Missing Slack error");
    return block.text?.text ?? "";
  };

  test("shortens a long message without breaking characters", () => {
    for (const message of [
      "A".repeat(4000),
      "&<>".repeat(1000),
      `A${"&<>".repeat(1000)}`,
      "\u{1F680}".repeat(2000),
      `A${"\u{1F680}".repeat(2000)}`,
    ]) {
      const text = errorText(message);
      expect(text.length).toBeLessThanOrEqual(3000);
      expect(text.endsWith("…```")).toBe(true);
      expect(text).not.toMatch(/&(?!amp;|lt;|gt;)/);
      expect(text.isWellFormed()).toBe(true);
    }
  });

  test("keeps a message that fits as it is", () => {
    const message = "A".repeat(3000 - 14);
    expect(errorText(message)).toBe(`*Error*\n\`\`\`${message}\`\`\``);
  });
});
