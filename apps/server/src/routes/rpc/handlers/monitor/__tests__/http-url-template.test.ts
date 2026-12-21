import { create } from "@bufbuild/protobuf";
import { createValidator } from "@bufbuild/protovalidate";
import {
  CreateHTTPMonitorRequestSchema,
  HTTPMethod,
  Periodicity,
} from "@openstatus/proto/monitor/v1";
import { describe, expect, test } from "vitest";

const validator = createValidator();

function request(url: string) {
  return create(CreateHTTPMonitorRequestSchema, {
    monitor: {
      name: "templated",
      url,
      periodicity: Periodicity.PERIODICITY_1M,
      method: HTTPMethod.HTTP_METHOD_GET,
    },
  });
}

// The service decides whether a URL without a placeholder parses.
describe("CreateHTTPMonitorRequest url", () => {
  test("accepts a {{KEY}} placeholder", () => {
    for (const url of [
      "https://{{HOST}}/x",
      "{{BASE_URL}}/health",
      "https://api.example.com/{{PATH}}",
    ]) {
      expect(
        validator.validate(CreateHTTPMonitorRequestSchema, request(url)).kind,
      ).toBe("valid");
    }
  });

  test("keeps the length limits", () => {
    expect(
      validator.validate(CreateHTTPMonitorRequestSchema, request("")).kind,
    ).toBe("invalid");
    expect(
      validator.validate(
        CreateHTTPMonitorRequestSchema,
        request(`https://example.com/${"a".repeat(2048)}`),
      ).kind,
    ).toBe("invalid");
  });
});
