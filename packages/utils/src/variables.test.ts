import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { CheckerMonitor } from "./checker-payload";
import {
  ENVIRONMENT_VARIABLE_KEY,
  hasVariable,
  isHeaderSafeValue,
  monitorHasVariable,
  resolveCheckerMonitor,
  resolveVariables,
  unknownVariables,
  unsafeHeaderVariables,
  type VariableContext,
  variableNames,
} from "./variables";

type ParityCase = {
  name: string;
  text: string;
  variables: Record<string, string>;
  context: VariableContext;
  expected: string;
};

// The private-location agent runs the same file in Go.
const { cases } = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../variables-parity-cases.json", import.meta.url)),
    "utf8",
  ),
) as { cases: ParityCase[] };

describe("variables parity cases", () => {
  it("has cases", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    expect(resolveVariables(c.text, c.variables, c.context)).toBe(c.expected);
  });
});

describe("resolveVariables", () => {
  it("leaves the text alone without variables", () => {
    expect(resolveVariables("{{A}}", null)).toBe("{{A}}");
    expect(resolveVariables("{{A}}", undefined)).toBe("{{A}}");
  });

  it("gives the same result on repeated calls", () => {
    const vars = { A: "1" };
    expect(resolveVariables("{{A}} {{A}}", vars)).toBe("1 1");
    expect(resolveVariables("{{A}} {{A}}", vars)).toBe("1 1");
    expect(hasVariable("{{A}}")).toBe(true);
    expect(hasVariable("{{A}}")).toBe(true);
  });

  it("does not read inherited keys", () => {
    const vars: Record<string, string> = Object.create({ INHERITED: "x" });
    expect(resolveVariables("{{INHERITED}}", vars)).toBe("{{INHERITED}}");
  });
});

describe("ENVIRONMENT_VARIABLE_KEY", () => {
  it.each(["A", "_", "a_b", "_A1", "A".repeat(64)])("accepts %s", (key) => {
    expect(ENVIRONMENT_VARIABLE_KEY.test(key)).toBe(true);
  });

  it.each(["", "1A", "A-B", "A B", "A".repeat(65), "ä"])(
    "rejects %s",
    (key) => {
      expect(ENVIRONMENT_VARIABLE_KEY.test(key)).toBe(false);
    },
  );
});

describe("hasVariable", () => {
  it("matches a well-formed placeholder only", () => {
    expect(hasVariable("https://{{HOST}}/x")).toBe(true);
    expect(hasVariable("{{unknown_key}}")).toBe(true);
    expect(hasVariable("{{ unknown_key }}")).toBe(false);
    expect(hasVariable("{{ unknown_key}}")).toBe(false);
    expect(hasVariable("{{unknown_key }}")).toBe(false);
    expect(hasVariable("https://example.com/{{")).toBe(false);
    expect(hasVariable("{{1A}}")).toBe(false);
    expect(hasVariable("{{}}")).toBe(false);
    expect(hasVariable("")).toBe(false);
    expect(hasVariable(null)).toBe(false);
    expect(hasVariable(undefined)).toBe(false);
  });
});

describe("variableNames", () => {
  it("lists each key once in order of first use", () => {
    expect(variableNames("{{B}} {{A}} {{B}} {{1x}} {{c}}")).toEqual([
      "B",
      "A",
      "c",
    ]);
    expect(variableNames("{{ A }} {{B }} {{\tC}}")).toEqual([]);
    expect(variableNames(null)).toEqual([]);
  });
});

describe("unknownVariables", () => {
  it("names the keys the workspace does not have", () => {
    expect(
      unknownVariables(
        ["https://{{HOST}}/{{PATH}}", null, "Bearer {{TOKEN}}", "{{PATH}}"],
        ["HOST"],
      ),
    ).toEqual(["PATH", "TOKEN"]);
    expect(unknownVariables(["{{HOST}}"], new Set(["HOST"]))).toEqual([]);
  });

  it("is case sensitive", () => {
    expect(unknownVariables(["{{host}}"], ["HOST"])).toEqual(["host"]);
  });
});

describe("header safety", () => {
  it("refuses control characters", () => {
    expect(isHeaderSafeValue("Bearer abc é")).toBe(true);
    expect(isHeaderSafeValue("a\nb")).toBe(false);
    expect(isHeaderSafeValue("a\rb")).toBe(false);
    expect(isHeaderSafeValue("a\tb")).toBe(false);
    expect(isHeaderSafeValue("a\u007fb")).toBe(false);
  });

  it("names referenced keys a header would refuse", () => {
    expect(
      unsafeHeaderVariables(["{{GOOD}} {{BAD}}", "{{MISSING}}", null], {
        GOOD: "ok",
        BAD: "line\nbreak",
        UNUSED: "also\nbad",
      }),
    ).toEqual(["BAD"]);
    expect(unsafeHeaderVariables(["{{BAD}}"], null)).toEqual([]);
  });
});

function monitor(overrides: Partial<CheckerMonitor> = {}): CheckerMonitor {
  return {
    id: 1,
    workspaceId: 1,
    jobType: "http",
    url: "https://{{HOST}}/health",
    method: "POST",
    body: '{"token":"{{TOKEN}}"}',
    headers: [
      { key: "Authorization", value: "Bearer {{TOKEN}}" },
      { key: "X-{{HOST}}", value: "plain" },
    ],
    assertions:
      '[{"version":"v1","type":"textBody","compare":"contains","target":"{{TOKEN}}"}]',
    degradedAfter: null,
    timeout: 45000,
    retry: 3,
    followRedirects: true,
    otelEndpoint: "https://{{HOST}}/v1/traces",
    otelHeaders: [{ key: "x-api-key", value: "{{TOKEN}}" }],
    grpcService: "{{SERVICE}}",
    grpcTls: null,
    ...overrides,
  };
}

const vars = { HOST: "api.example.com", TOKEN: "secret", SERVICE: "svc" };

describe("resolveCheckerMonitor", () => {
  it("resolves url, header values, body and OTel header values", () => {
    const resolved = resolveCheckerMonitor(monitor(), vars);
    expect(resolved.url).toBe("https://api.example.com/health");
    expect(resolved.body).toBe('{"token":"secret"}');
    expect(resolved.headers).toEqual([
      { key: "Authorization", value: "Bearer secret" },
      { key: "X-{{HOST}}", value: "plain" },
    ]);
    expect(resolved.otelHeaders).toEqual([
      { key: "x-api-key", value: "secret" },
    ]);
  });

  it("leaves header names, assertions, otelEndpoint and grpcService alone", () => {
    const input = monitor();
    const resolved = resolveCheckerMonitor(input, vars);
    expect(resolved.headers[1]?.key).toBe("X-{{HOST}}");
    expect(resolved.assertions).toBe(input.assertions);
    expect(resolved.otelEndpoint).toBe("https://{{HOST}}/v1/traces");
    expect(resolved.grpcService).toBe("{{SERVICE}}");
  });

  it("does not insert a value with a line break into a header, but does into the body", () => {
    const resolved = resolveCheckerMonitor(monitor(), {
      ...vars,
      TOKEN: "one\ntwo",
    });
    expect(resolved.headers[0]?.value).toBe("Bearer {{TOKEN}}");
    expect(resolved.otelHeaders[0]?.value).toBe("{{TOKEN}}");
    expect(resolved.body).toBe('{"token":"one\ntwo"}');
    expect(resolved.url).toBe("https://api.example.com/health");
  });

  it("does not mutate its input", () => {
    const input = monitor();
    const snapshot = structuredClone(input);
    const resolved = resolveCheckerMonitor(input, vars);
    expect(resolved).not.toBe(input);
    expect(resolved.headers).not.toBe(input.headers);
    expect(input).toEqual(snapshot);
  });

  it("returns the same reference when there is nothing to do", () => {
    const input = monitor();
    expect(resolveCheckerMonitor(input, null)).toBe(input);
    expect(resolveCheckerMonitor(input, undefined)).toBe(input);
    expect(resolveCheckerMonitor(input, {})).toBe(input);

    const plain = monitor({
      url: "https://example.com/{{",
      body: null,
      headers: [{ key: "X-{{HOST}}", value: "v" }],
      otelHeaders: [],
    });
    expect(resolveCheckerMonitor(plain, vars)).toBe(plain);
  });

  it("keeps a null body null", () => {
    const resolved = resolveCheckerMonitor(monitor({ body: null }), vars);
    expect(resolved.body).toBeNull();
    expect(resolved.url).toBe("https://api.example.com/health");
  });

  it("keeps the wider row type and its extra fields", () => {
    const row = { ...monitor(), name: "{{HOST}}" };
    const resolved: typeof row = resolveCheckerMonitor(row, vars);
    expect(resolved.name).toBe("{{HOST}}");
    expect(resolved.url).toBe("https://api.example.com/health");
  });

  it("gives the same result twice", () => {
    const input = monitor();
    expect(resolveCheckerMonitor(input, vars)).toEqual(
      resolveCheckerMonitor(input, vars),
    );
  });
});

describe("monitorHasVariable", () => {
  it("looks at the fields that resolve only", () => {
    expect(monitorHasVariable(monitor())).toBe(true);
    expect(
      monitorHasVariable(
        monitor({
          url: "https://example.com",
          body: null,
          headers: [{ key: "X-{{HOST}}", value: "v" }],
          otelHeaders: [],
        }),
      ),
    ).toBe(false);
    expect(
      monitorHasVariable(
        monitor({
          url: "https://example.com",
          body: null,
          headers: [],
          otelHeaders: [{ key: "k", value: "{{A}}" }],
        }),
      ),
    ).toBe(true);
  });
});
