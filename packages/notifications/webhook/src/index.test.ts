import type { NotificationContext } from "@openstatus/notification-base";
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
  DEFAULT_TIMEOUT_MS,
  sendAlert,
  sendDegraded,
  sendRecovery,
  sendTest,
} from "./index";

describe("Webhook sendTest", () => {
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

  test("should send test webhook successfully", async () => {
    const url = "https://example.com/webhook";
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 200 })),
      );

    const result = await sendTest({ url });

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(url);
    expect(fetchMock.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        method: "post",
        body: expect.any(String),
        headers: { "Content-Type": "application/json" },
      }),
    );

    const callArgs = fetchMock.mock.calls[0];
    const body = JSON.parse(callArgs[1].body);
    expect(body).toMatchObject({
      monitor: {
        id: 1,
        name: "test",
        url: "http://openstat.us",
      },
      status: "recovered",
      statusCode: 200,
      latency: 1337,
    });
    expect(typeof body.cronTimestamp).toBe("number");
  });

  test("should send test webhook with headers", async () => {
    const url = "https://example.com/webhook";
    const headers = [
      { key: "Authorization", value: "Bearer token123" },
      { key: "Content-Type", value: "application/json" },
    ];
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 200 })),
      );

    const result = await sendTest({ url, headers });

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(url);
    expect(fetchMock.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        method: "post",
        body: expect.any(String),
        headers: {
          Authorization: "Bearer token123",
          "Content-Type": "application/json",
        },
      }),
    );
  });

  test("should throw error when response is not ok", async () => {
    const url = "https://example.com/webhook";
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 400 })),
      );

    await expect(sendTest({ url })).rejects.toThrow("Failed to send test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("should throw error when fetch fails", async () => {
    const url = "https://example.com/webhook";
    const networkError = new Error("Network error");
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.reject(networkError));

    await expect(sendTest({ url })).rejects.toThrow("Failed to send test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("should send test webhook with empty headers array", async () => {
    const url = "https://example.com/webhook";
    const headers: { key: string; value: string }[] = [];
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 200 })),
      );

    const result = await sendTest({ url, headers });

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0];
    // Empty headers array should still include Content-Type
    expect(callArgs[1].headers).toEqual({ "Content-Type": "application/json" });
  });

  test("should send test webhook with 500 status code", async () => {
    const url = "https://example.com/webhook";
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 500 })),
      );

    await expect(sendTest({ url })).rejects.toThrow("Failed to send test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("should send test webhook with 201 status code (success)", async () => {
    const url = "https://example.com/webhook";
    fetchMock.mockRestore();
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 201 })),
      );

    const result = await sendTest({ url });

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * A fetch that never answers and rejects only once its signal aborts, like a
 * webhook endpoint that hangs. Returns the mock and the signal it received.
 */
function mockHangingFetch() {
  const captured: { signal?: AbortSignal } = {};
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((_url, init) => {
      captured.signal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        const signal = captured.signal;
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    });
  return { mock, captured };
}

describe("Webhook delivery deadline", () => {
  const context = {
    monitor: { id: 1, name: "test-monitor", url: "https://example.com" },
    notification: {
      data: JSON.stringify({
        webhook: {
          endpoint: "https://example.com/webhook",
          headers: [{ key: "X-Test", value: "1" }],
        },
      }),
    },
    cronTimestamp: 1700000000000,
    statusCode: 500,
    latency: 250,
    message: "Server Error",
  } as unknown as NotificationContext;

  let fetchMock: MockInstance;

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("defaults to a 10 second deadline", () => {
    fetchMock = vi.spyOn(globalThis, "fetch");
    expect(DEFAULT_TIMEOUT_MS).toBe(10_000);
  });

  test.each([
    ["sendAlert", sendAlert],
    ["sendRecovery", sendRecovery],
    ["sendDegraded", sendDegraded],
  ])("%s passes a deadline signal and the custom headers", async (_, send) => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));

    await send(context);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.com/webhook");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toMatchObject({
      "Content-Type": "application/json",
      "X-Test": "1",
    });
  });

  test("sendAlert fails once the timeoutMs option expires", async () => {
    const hanging = mockHangingFetch();
    fetchMock = hanging.mock;

    const start = Date.now();
    await expect(sendAlert(context, { timeoutMs: 20 })).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(hanging.captured.signal?.aborted).toBe(true);
  });

  test("sendAlert honors the timeoutMs set on the context", async () => {
    const hanging = mockHangingFetch();
    fetchMock = hanging.mock;

    const start = Date.now();
    await expect(sendAlert({ ...context, timeoutMs: 20 })).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(1000);
  });

  test("sendAlert stops as soon as the context signal aborts", async () => {
    const hanging = mockHangingFetch();
    fetchMock = hanging.mock;
    const controller = new AbortController();

    const start = Date.now();
    const promise = sendAlert({ ...context, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(promise).rejects.toThrow();
    // Well under the 10 second default, so the context signal is what stopped it.
    expect(Date.now() - start).toBeLessThan(1000);
  });

  test("sendTest fails once timeoutMs expires", async () => {
    const hanging = mockHangingFetch();
    fetchMock = hanging.mock;

    const start = Date.now();
    await expect(
      sendTest({ url: "https://example.com/webhook", timeoutMs: 20 }),
    ).rejects.toThrow("Failed to send test");
    expect(Date.now() - start).toBeLessThan(1000);
    expect(hanging.captured.signal?.aborted).toBe(true);
  });
});
