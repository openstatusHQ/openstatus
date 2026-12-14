import type { ImportSummary } from "@openstatus/importers/types";
import { describe, expect, it } from "vitest";

import { canImport } from "./import-preview";

function preview(over: Partial<ImportSummary> = {}): ImportSummary {
  return {
    provider: "statuspage",
    status: "completed",
    startedAt: new Date(),
    completedAt: new Date(),
    phases: [],
    errors: [],
    ...over,
  };
}

describe("canImport", () => {
  it("waits for a preview", () => {
    expect(canImport(undefined)).toBe(false);
  });

  it("allows an import whose preview only carries warnings", () => {
    expect(
      canImport(
        preview({
          errors: [
            "Only email subscribers are supported. 3 non-email subscribers were skipped.",
          ],
        }),
      ),
    ).toBe(true);
  });

  it("blocks a preview that failed", () => {
    expect(
      canImport(
        preview({ status: "failed", errors: ['No page found with ID "x".'] }),
      ),
    ).toBe(false);
  });
});
