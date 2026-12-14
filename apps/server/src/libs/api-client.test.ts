import { describe, expect, test } from "vitest";

import { apiClient } from "./api-client";

const client = (userAgent?: string) =>
  apiClient(new Headers(userAgent ? { "user-agent": userAgent } : {}));

describe("apiClient", () => {
  test.each([
    ["openstatus-cli/v1.3.2 (darwin; arm64)", "cli"],
    [
      "terraform-provider-openstatus/0.4.0 connect-go/1.18.1 (go1.23)",
      "terraform",
    ],
    [
      "Terraform/1.9.5 (+https://www.terraform.io) terraform-provider-openstatus/0.4.0",
      "terraform",
    ],
    ["openstatus-sdk-node/1.2.0", "sdk-node"],
    ["openstatus-go/0.3.0", "sdk-go"],
    ["connect-go/1.18.1 (go1.23.4)", "connect-go"],
    ["connect-es/2.0.0", "connect-es"],
    ["curl/8.7.1", "curl"],
    ["node", "node"],
    ["python-requests/2.32.3", "python"],
    ["Go-http-client/2.0", "go"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "browser"],
    ["Datadog/Synthetics", "other"],
  ])("%s is %s", (userAgent, expected) => {
    expect(client(userAgent)).toBe(expected);
  });

  test("no User-Agent is unknown", () => {
    expect(client()).toBe("unknown");
    expect(client("   ")).toBe("unknown");
  });
});
