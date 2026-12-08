import { describe, expect, test, vi } from "vitest";

import { ttlCache } from "./ttl-cache";

function setup(ttlMs = 1000, max = 2) {
  let time = 0;
  const load = vi.fn(async (key: string): Promise<string | null> =>
    key === "missing" ? null : `${key}@${time}`,
  );
  const get = ttlCache(load, { ttlMs, max, now: () => time });
  return { get, load, advance: (ms: number) => (time += ms) };
}

describe("ttlCache", () => {
  test("serves a hit without loading again", async () => {
    const { get, load, advance } = setup();
    expect(await get("a")).toBe("a@0");
    advance(999);
    expect(await get("a")).toBe("a@0");
    expect(load).toHaveBeenCalledTimes(1);
  });

  test("loads again once the entry expires", async () => {
    const { get, load, advance } = setup();
    await get("a");
    advance(1000);
    expect(await get("a")).toBe("a@1000");
    expect(load).toHaveBeenCalledTimes(2);
  });

  test("never keeps a miss", async () => {
    const { get, load } = setup();
    expect(await get("missing")).toBeNull();
    expect(await get("missing")).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  test("evicts the oldest entry at the size limit", async () => {
    const { get, load } = setup();
    await get("a");
    await get("b");
    await get("c");
    await get("b");
    expect(load).toHaveBeenCalledTimes(3);
    await get("a");
    expect(load).toHaveBeenCalledTimes(4);
  });
});
