import { describe, expect, test } from "vitest";

import { ForbiddenError } from "../errors";
import { type Feature, isFeatureEnabled, requireFeature } from "../features";
import type { Workspace } from "../types";

const none = new Set<string>();
// A placeholder outside the registry, so the logic is tested apart from it.
const feature = "test-feature" as Feature;

describe("isFeatureEnabled", () => {
  test("workspace off the allowlist", () => {
    expect(isFeatureEnabled({ id: 987654321 }, feature, none)).toBe(false);
  });

  test("env override enables it for every workspace", () => {
    expect(
      isFeatureEnabled({ id: 987654321 }, feature, new Set([feature])),
    ).toBe(true);
  });

  test("gcp-regions is enabled for workspace 1 only by default", () => {
    expect(isFeatureEnabled({ id: 1 }, "gcp-regions", none)).toBe(true);
    expect(isFeatureEnabled({ id: 2 }, "gcp-regions", none)).toBe(false);
    expect(
      isFeatureEnabled({ id: 2 }, "gcp-regions", new Set(["gcp-regions"])),
    ).toBe(true);
  });
});

describe("requireFeature", () => {
  test("throws ForbiddenError when disabled", () => {
    const processEnv: Record<string, string | undefined> = process.env;
    const saved = processEnv.OPENSTATUS_FEATURES;
    delete processEnv.OPENSTATUS_FEATURES;
    try {
      const workspace = { id: 987654321 } as Workspace;
      expect(() =>
        requireFeature(
          { workspace, actor: { type: "system", job: "test" } },
          feature,
        ),
      ).toThrow(ForbiddenError);
    } finally {
      if (saved !== undefined) processEnv.OPENSTATUS_FEATURES = saved;
    }
  });
});
