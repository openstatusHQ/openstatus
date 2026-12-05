import { afterEach, describe, expect, test, vi } from "vitest";

import { deleteOriginal, respondLater } from "./response-url";

describe("response-url", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("respondLater passes an AbortSignal timeout to fetch", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));

    await respondLater("https://hooks.slack.com/commands/test", {
      text: "Hello",
    });

    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe("https://hooks.slack.com/commands/test");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  test("deleteOriginal passes an AbortSignal timeout to fetch", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));

    await deleteOriginal("https://hooks.slack.com/actions/test");

    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe("https://hooks.slack.com/actions/test");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});
