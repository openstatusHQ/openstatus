import { describe, expect, test, vi } from "vitest";

import { createTtlCache } from "./cached-page-row";

describe("createTtlCache", () => {
  test("caches positive and negative (null) lookups until TTL expires", async () => {
    let time = 1_000;
    const loader = vi.fn(async (key: string) =>
      key === "acme" ? { slug: "acme" } : null,
    );
    const cache = createTtlCache(loader, {
      ttlMs: 30_000,
      now: () => time,
      enabled: () => true,
    });

    expect(await cache.get("ACME")).toEqual({
      value: { slug: "acme" },
      fromCache: false,
    });
    expect(await cache.get("acme")).toEqual({
      value: { slug: "acme" },
      fromCache: true,
    });
    expect(await cache.get("missing")).toEqual({
      value: null,
      fromCache: false,
    });
    expect(await cache.get("MISSING")).toEqual({
      value: null,
      fromCache: true,
    });
    expect(loader).toHaveBeenCalledTimes(2);

    time += 30_000;
    expect(await cache.get("acme")).toEqual({
      value: { slug: "acme" },
      fromCache: false,
    });
    expect(loader).toHaveBeenCalledTimes(3);
  });

  test("deduplicates concurrent in-flight lookups for the same key", async () => {
    let resolveLoad: ((value: string) => void) | undefined;
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const cache = createTtlCache(loader, { enabled: () => true });

    const p1 = cache.get("acme");
    const p2 = cache.get("ACME");
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoad?.("ok");
    expect(await Promise.all([p1, p2])).toEqual([
      { value: "ok", fromCache: false },
      { value: "ok", fromCache: true },
    ]);
  });

  test("supports bypassCache to refresh after password rotation", async () => {
    let version = 1;
    const loader = vi.fn(async () => `v${version}`);
    const cache = createTtlCache(loader, { enabled: () => true });

    expect(await cache.get("acme")).toEqual({ value: "v1", fromCache: false });
    version = 2;
    expect(await cache.get("acme")).toEqual({ value: "v1", fromCache: true });
    expect(await cache.get("acme", { bypassCache: true })).toEqual({
      value: "v2",
      fromCache: false,
    });
    expect(await cache.get("acme")).toEqual({ value: "v2", fromCache: true });
  });

  test("evicts the least-recently-used entry when maxEntries is reached", async () => {
    const loader = vi.fn(async (key: string) => key);
    const cache = createTtlCache(loader, {
      maxEntries: 2,
      enabled: () => true,
    });

    await cache.get("a");
    await cache.get("b");
    // Touch "a" so "b" becomes least-recently-used.
    await cache.get("a");
    await cache.get("c");

    expect(await cache.get("a")).toEqual({ value: "a", fromCache: true });
    expect(await cache.get("b")).toEqual({ value: "b", fromCache: false });
  });
});
