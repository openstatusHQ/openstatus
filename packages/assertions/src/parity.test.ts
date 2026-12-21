import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  DnsRecordAssertion,
  HeaderAssertion,
  JsonBodyAssertion,
  StatusAssertion,
  TextBodyAssertion,
  assertion,
} from "./v1";

type Case = {
  type: "status" | "header" | "textBody" | "jsonBody" | "dnsRecord";
  compare: string;
  target: string | number;
  key?: string;
  path?: string;
  input: {
    status?: number;
    body?: string;
    headers?: Record<string, string>;
    records?: string[];
  };
  want: boolean;
  unvalidated?: boolean;
};

// safe because unvalidated parity cases intentionally bypass Zod enums to test fail-closed evaluation
function asUnvalidatedSchema<T>(raw: unknown): T {
  return raw as T;
}

// The Go checker runs the same file in apps/checker/pkg/assertions.
const { cases } = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../parity-cases.json", import.meta.url)),
    "utf8",
  ),
) as { cases: Case[] };

function evaluate(c: Case): boolean {
  const raw = {
    type: c.type,
    compare: c.compare,
    target: c.target,
    key: c.key,
    path: c.path,
  };
  const schema = c.unvalidated
    ? asUnvalidatedSchema<ReturnType<typeof assertion.parse>>({
        version: "v1",
        ...raw,
      })
    : assertion.parse(raw);
  const http = {
    status: c.input.status ?? 200,
    body: c.input.body ?? "",
    header: c.input.headers ?? {},
  };
  switch (schema.type) {
    case "status":
      return new StatusAssertion(schema).assert(http).success;
    case "header":
      return new HeaderAssertion(schema).assert(http).success;
    case "textBody":
      return new TextBodyAssertion(schema).assert(http).success;
    case "jsonBody":
      return new JsonBodyAssertion(schema).assert(http).success;
    case "dnsRecord":
      return new DnsRecordAssertion(schema).assert({
        records: { [schema.key]: c.input.records ?? [] },
      }).success;
    default:
      throw new Error(`no parity cases for ${schema.type}`);
  }
}

describe("parity with the Go checker", () => {
  it("has cases", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)("$type $compare $target on $input", (c) => {
    expect(evaluate(c)).toBe(c.want);
  });
});
