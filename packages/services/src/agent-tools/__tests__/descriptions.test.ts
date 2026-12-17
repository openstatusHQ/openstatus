import { describe, expect, test } from "vitest";

import { agentTools } from "../index";

const toolNames = Object.keys(agentTools);

describe("agent tool descriptions", () => {
  test("every description explains its purpose beyond the name", () => {
    for (const tool of Object.values(agentTools)) {
      expect(tool.description.length, tool.name).toBeGreaterThan(
        tool.name.length,
      );
      expect(tool.description.trim(), tool.name).not.toBe("");
    }
  });

  test("every description names a sibling tool for selection", () => {
    for (const tool of Object.values(agentTools)) {
      const siblings = toolNames.filter((name) => name !== tool.name);
      expect(
        siblings.some((name) => tool.description.includes(name)),
        `${tool.name} should name at least one sibling tool`,
      ).toBe(true);
    }
  });
});
