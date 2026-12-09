import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();

// Round-trips through JSON like the real Upstash client.
vi.mock("@openstatus/upstash", async () => {
  const { cacheThrough } =
    await import("@openstatus/upstash/src/redis/cache-through");
  return {
    cacheThrough,
    redis: {
      get: async (key: string) => {
        const raw = store.get(key);
        return raw === undefined ? null : JSON.parse(raw);
      },
      set: async (key: string, value: unknown) => {
        store.set(key, JSON.stringify(value));
        return "OK";
      },
    },
  };
});

const { cachedRead } = await import("./read-cache");

describe("cachedRead", () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;

  afterEach(() => {
    // assigning `undefined` would store the truthy string "undefined"
    if (url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = url;
  });

  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = "http://redis.test";
    store.clear();
  });

  it("caches a null result by default", async () => {
    const load = vi.fn(async (_slug: string) => null);
    const read = cachedRead("test:null", load, 60);

    expect(await read("missing")).toBeNull();
    expect(await read("missing")).toBeNull();

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("returns but does not store a result shouldCache rejects", async () => {
    const rows: Record<string, { slug: string }> = {
      github: { slug: "github" },
    };
    const load = vi.fn(async (slug: string) => rows[slug] ?? null);
    const read = cachedRead("test:skip-miss", load, 60, {
      shouldCache: (row) => row !== null,
    });

    expect(await read("made-up")).toBeNull();
    expect(await read("made-up")).toBeNull();
    await read("github");
    await read("github");

    expect(load.mock.calls.map(([slug]) => slug)).toEqual([
      "made-up",
      "made-up",
      "github",
    ]);
    expect([...store.keys()]).toEqual(['test:skip-miss:"github"']);
  });

  it("caches a read that takes no params", async () => {
    const load = vi.fn(async (_: void) => [{ slug: "github" }]);
    const read = cachedRead("test:no-params", load, 60);

    await read();
    const hit = await read();

    expect(load).toHaveBeenCalledTimes(1);
    expect(hit).toEqual([{ slug: "github" }]);
  });

  it("keeps reads with the same params apart by name", async () => {
    const service = cachedRead("test:service", async (_: string) => "a", 60);
    const component = cachedRead(
      "test:component",
      async (_: string) => "b",
      60,
    );

    expect(await service("github")).toBe("a");
    expect(await component("github")).toBe("b");
    expect([...store.keys()].sort()).toEqual([
      'test:component:"github"',
      'test:service:"github"',
    ]);
  });

  it("keeps nested Date values on a hit", async () => {
    const deletedAt = new Date("2026-11-16T00:00:00.000Z");
    const load = vi.fn(async (_slug: string) => ({
      service: { slug: "gone", deletedAt },
    }));
    const read = cachedRead("test:date", load, 60);

    await read("gone");
    const hit = await read("gone");

    expect(load).toHaveBeenCalledTimes(1);
    expect(hit.service.deletedAt).toBeInstanceOf(Date);
    expect(hit.service.deletedAt.getTime()).toBe(deletedAt.getTime());
  });

  it("reads straight through when Redis is not configured", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    const load = vi.fn(async (_slug: string) => "fresh");
    const read = cachedRead("test:no-redis", load, 60);

    await read("github");
    await read("github");

    expect(load).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
  });
});
