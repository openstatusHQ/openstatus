import { create } from "@bufbuild/protobuf";
import { createValidator } from "@bufbuild/protovalidate";
import {
  CreateHTTPMonitorRequestSchema,
  HTTPMethod,
  Periodicity,
} from "@openstatus/proto/monitor/v1";
import { describe, expect, test } from "vitest";

import { validateMonitorPatchBounds } from "../validators";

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

describe("gRPC target", () => {
  const validate = (uri: string) =>
    validateMonitorPatchBounds({ uri }, { jobType: "grpc" });

  test("accepts a placeholder host with a numeric port", () => {
    expect(() => validate("{{HOST}}:443")).not.toThrow();
  });

  test("says a placeholder port is not allowed", () => {
    expect(() => validate("{{HOST}}:{{PORT}}")).toThrow(
      /placeholder is allowed in the host only/,
    );
    expect(() => validate("example.com:{{PORT}}")).toThrow(
      /placeholder is allowed in the host only/,
    );
  });

  test("keeps the format message for other invalid targets", () => {
    expect(() => validate("example.com")).toThrow(/host:port format/);
  });
});
