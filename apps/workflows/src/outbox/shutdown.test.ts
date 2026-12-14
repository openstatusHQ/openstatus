import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { OUTBOX_STOP_GRACE_MS } from "./index";

describe("shutdown grace", () => {
  test("fits inside Fly's kill timeout with room to release and flush", () => {
    const flyToml = readFileSync(
      join(import.meta.dirname, "../../fly.toml"),
      "utf8",
    );
    const match = flyToml.match(/^kill_timeout\s*=\s*"(\d+)s"/m);
    expect(match).not.toBeNull();
    const killTimeoutMs = Number(match?.[1]) * 1000;
    expect(OUTBOX_STOP_GRACE_MS + 5_000).toBeLessThanOrEqual(killTimeoutMs);
  });
});
