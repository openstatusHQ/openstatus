import { describe, expect, test } from "vitest";

import { STATUS_MCP_URL, statusMcpPrompt } from "./status-prompt";

describe("statusMcpPrompt", () => {
  test("asks for one service by slug", () => {
    const prompt = statusMcpPrompt({ service: "cursor" });
    expect(prompt).toContain(STATUS_MCP_URL);
    expect(prompt).toContain('get_status with service "cursor"');
    expect(prompt).not.toContain("component");
  });

  test("names the component on a component page", () => {
    expect(statusMcpPrompt({ service: "cursor", component: "ide" })).toContain(
      'service "cursor" and component "ide"',
    );
  });

  test("asks for current outages on the index", () => {
    expect(statusMcpPrompt(null)).toContain("list_current_outages");
  });
});
