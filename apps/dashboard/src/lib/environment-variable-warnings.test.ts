import { describe, expect, it } from "vitest";

import {
  headerVariableWarnings,
  monitorVariableWarnings,
} from "./environment-variable-warnings";

const variables = [
  { key: "BASE_URL", value: "https://api.example.com" },
  { key: "TOKEN", value: "secret" },
  { key: "MULTILINE", value: "a\nb" },
];

describe("monitorVariableWarnings", () => {
  it("is empty while the variables are loading", () => {
    expect(
      monitorVariableWarnings(
        { type: "http", url: "{{MISSING}}/health" },
        undefined,
      ),
    ).toEqual({ unknown: [], unsafeHeader: [] });
  });

  it("names unknown keys across url, header values and body, once each", () => {
    expect(
      monitorVariableWarnings(
        {
          type: "http",
          method: "POST",
          url: "{{BASE_URL}}/{{PATH}}",
          headers: [
            { key: "Authorization", value: "Bearer {{TOKEN}}" },
            { key: "X-Tenant", value: "{{TENANT}}" },
          ],
          body: '{"path":"{{PATH}}","region":"{{REGION}}"}',
        },
        variables,
      ),
    ).toEqual({ unknown: ["PATH", "TENANT", "REGION"], unsafeHeader: [] });
  });

  it("does not name a key written with spaces inside the braces", () => {
    expect(
      monitorVariableWarnings(
        { type: "http", url: "{{BASE_URL}}/{{ MISSING }}" },
        variables,
      ).unknown,
    ).toEqual([]);
  });

  it("is case-sensitive", () => {
    expect(
      monitorVariableWarnings({ type: "http", url: "{{base_url}}" }, variables)
        .unknown,
    ).toEqual(["base_url"]);
  });

  it("ignores a body the method does not send", () => {
    expect(
      monitorVariableWarnings(
        { type: "http", method: "GET", url: "", body: "{{MISSING}}" },
        variables,
      ).unknown,
    ).toEqual([]);
  });

  it("ignores header names", () => {
    expect(
      monitorVariableWarnings(
        {
          type: "http",
          url: "",
          headers: [{ key: "{{MISSING}}", value: "x" }],
        },
        variables,
      ).unknown,
    ).toEqual([]);
  });

  it("names keys whose value cannot go into a header", () => {
    expect(
      monitorVariableWarnings(
        {
          type: "http",
          url: "{{MULTILINE}}",
          headers: [{ key: "X-Value", value: "{{MULTILINE}}" }],
        },
        variables,
      ),
    ).toEqual({ unknown: [], unsafeHeader: ["MULTILINE"] });
  });

  it("reads gRPC metadata as headers", () => {
    expect(
      monitorVariableWarnings(
        {
          type: "grpc",
          url: "{{HOST}}:443",
          headers: [{ key: "authorization", value: "{{MISSING}}" }],
        },
        variables,
      ).unknown,
    ).toEqual(["HOST", "MISSING"]);
  });

  it("reads only the target of other types", () => {
    expect(
      monitorVariableWarnings(
        {
          type: "tcp",
          url: "{{HOST}}:5432",
          headers: [{ key: "x", value: "{{IGNORED}}" }],
        },
        variables,
      ).unknown,
    ).toEqual(["HOST"]);
  });

  it("has nothing to say about heartbeats or an unset type", () => {
    for (const type of ["heartbeat", undefined]) {
      expect(
        monitorVariableWarnings({ type, url: "{{MISSING}}" }, variables),
      ).toEqual({ unknown: [], unsafeHeader: [] });
    }
  });
});

describe("headerVariableWarnings", () => {
  it("is empty while the variables are loading", () => {
    expect(headerVariableWarnings(["{{MISSING}}"], undefined)).toEqual({
      unknown: [],
      unsafeHeader: [],
    });
  });

  it("names an unknown key in a header value", () => {
    expect(
      headerVariableWarnings(["Bearer {{TOKEN}}", "{{MISSING}}"], variables),
    ).toEqual({ unknown: ["MISSING"], unsafeHeader: [] });
  });

  it("names a known key whose value has a line break", () => {
    expect(headerVariableWarnings(["{{MULTILINE}}"], variables)).toEqual({
      unknown: [],
      unsafeHeader: ["MULTILINE"],
    });
  });
});
