import { selectNotificationSchema } from "@openstatus/db/src/schema";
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
  sendAlert,
  sendDegraded,
  sendEscalation,
  sendRecovery,
} from "./index";

describe("Faraz SMS Notifications", () => {
  let fetchMock: MockInstance;
  const originalEnv = {
    FARAZSMS_API_KEY: process.env.FARAZSMS_API_KEY,
    FARAZSMS_LINE_NUMBER: process.env.FARAZSMS_LINE_NUMBER,
    FARAZSMS_API_URL: process.env.FARAZSMS_API_URL,
  };

  beforeEach(() => {
    process.env.FARAZSMS_API_KEY = "test-faraz-api-key";
    process.env.FARAZSMS_LINE_NUMBER = "3000505";
    delete process.env.FARAZSMS_API_URL;
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ status: "OK", code: 200 }), {
            status: 200,
          }),
        ),
      );
  });

  afterEach(() => {
    fetchMock.mockRestore();
    if (originalEnv.FARAZSMS_API_KEY !== undefined) {
      process.env.FARAZSMS_API_KEY = originalEnv.FARAZSMS_API_KEY;
    } else {
      delete process.env.FARAZSMS_API_KEY;
    }
    if (originalEnv.FARAZSMS_LINE_NUMBER !== undefined) {
      process.env.FARAZSMS_LINE_NUMBER = originalEnv.FARAZSMS_LINE_NUMBER;
    } else {
      delete process.env.FARAZSMS_LINE_NUMBER;
    }
    if (originalEnv.FARAZSMS_API_URL !== undefined) {
      process.env.FARAZSMS_API_URL = originalEnv.FARAZSMS_API_URL;
    } else {
      delete process.env.FARAZSMS_API_URL;
    }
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
    name: "Faraz SMS Notification",
    provider: "sms",
    workspaceId: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    data: '{"sms":"+989120000000"}',
  });

  test("Send Alert", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendAlert({
      // @ts-expect-error minimal test monitor
      monitor,
      notification,
      statusCode: 500,
      message: "Something went wrong",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.farazsms.com/ws/v1/sms/simple");
    expect(init.method).toBe("POST");
    expect(init.headers["Api-Key"]).toBe("test-faraz-api-key");
    expect(init.headers["Content-Type"]).toBe("application/json");

    const body = JSON.parse(init.body as string);
    expect(body.line_number).toBe("3000505");
    expect(body.recipients).toEqual(["+989120000000"]);
    expect(body.number_format).toBe("english");
    expect(body.text).toContain("API Health Check");
    expect(body.text).toContain("status code 500");
  });

  test("Send Alert without statusCode", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendAlert({
      // @ts-expect-error minimal test monitor
      monitor,
      notification,
      message: "Connection timeout",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.text).toContain("error: Connection timeout");
  });

  test("Send Recovery", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendRecovery({
      // @ts-expect-error minimal test monitor
      monitor,
      notification,
      statusCode: 200,
      message: "Service recovered",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.text).toContain("is up again");
    expect(body.text).toContain("API Health Check");
  });

  test("Send Degraded", async () => {
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendDegraded({
      // @ts-expect-error minimal test monitor
      monitor,
      notification,
      statusCode: 200,
      message: "High latency",
      cronTimestamp: Date.now(),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.text).toContain("is degraded");
  });

  test("Send Escalation", async () => {
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await sendEscalation({
      notification,
      severity: "critical",
      title: "Database unreachable",
      message: "Primary replica timed out",
      workspaceId: 1,
      escalationId: "esc-1",
    } as Parameters<typeof sendEscalation>[0]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.text).toBe(
      "[critical] Database unreachable: Primary replica timed out",
    );
  });

  test("Throws on non-OK HTTP response", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Unauthorized", { status: 401, statusText: "Unauthorized" }),
    );
    const monitor = createMockMonitor();
    const notification = selectNotificationSchema.parse(
      createMockNotification(),
    );

    await expect(
      sendAlert({
        // @ts-expect-error minimal test monitor
        monitor,
        notification,
        statusCode: 500,
        message: "Down",
        cronTimestamp: Date.now(),
      }),
    ).rejects.toThrow("Failed to send SMS via Faraz SMS: 401 Unauthorized");
  });
});
