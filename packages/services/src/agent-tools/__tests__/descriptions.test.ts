import { describe, expect, test } from "vitest";

import { agentTools } from "../index";

const toolNames = Object.keys(agentTools);

describe("agent tool descriptions", () => {
  test("every description explains its purpose beyond the name", () => {
    for (const tool of Object.values(agentTools)) {
      // A name-length check accepts a one-line stub. 100 characters is enough
      // to state purpose and a boundary, which is what selection needs.
      expect(tool.description.length, tool.name).toBeGreaterThanOrEqual(100);
    }
  });

  test("every description names a sibling tool for selection", () => {
    for (const tool of Object.values(agentTools)) {
      const siblings = toolNames.filter((name) => name !== tool.name);
      expect(
        // Word boundaries, so `get_monitor_status` does not count as `get_monitor`.
        siblings.some((name) =>
          new RegExp(`\\b${name}\\b`).test(tool.description),
        ),
        `${tool.name} should name at least one sibling tool`,
      ).toBe(true);
    }
  });
});
