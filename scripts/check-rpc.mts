/**
 * Fails when the hand-kept RPC maps drift from the proto services: every
 * public service has a scope group in `RPC_SERVICE_GROUP`, every mutating
 * method has an analytics entry in `RPC_EVENT_MAP` or is listed in
 * `RPC_UNTRACKED_METHODS`, and every `RPC_WRITE_SCOPED_READS` entry is a
 * `Get*`/`List*` method the proto does not mark `NO_SIDE_EFFECTS` (Connect
 * would otherwise serve it over GET).
 *
 * Also holds every `List*` method to one pagination shape, because a shipped
 * request or response field cannot change without breaking the protocol: see
 * `listProblems`.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PROTO_DIR = "packages/proto/api";
const INTERCEPTORS = "apps/server/src/routes/rpc/interceptors";
const SCOPE = `${INTERCEPTORS}/scope.ts`;
const TRACKING = `${INTERCEPTORS}/tracking.ts`;

// Unauthenticated liveness probe: no scope, nothing to track.
const UNSCOPED_SERVICES = ["openstatus.health.v1.HealthService"];

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

// `List*` methods that shipped with another pagination shape and have
// callers, so changing them breaks the protocol. Do not add to this list: a
// new method has no callers yet, so give it limit/offset/total_size.
const PAGINATION_EXCEPTIONS: Record<string, string> = {
  "openstatus.monitor.v1.MonitorService/ListMonitorHTTPResponseLogs":
    "pages by limit and offset, but returns a pagination message instead of total_size",
};

// Field names of the pagination styles this API does not use.
const FOREIGN_PAGING_FIELDS = new Set([
  "cursor",
  "next_cursor",
  "page_token",
  "next_page_token",
  "page",
  "page_size",
  "per_page",
]);

type Method = {
  key: string;
  read: boolean;
  name: string;
  request: string;
  response: string;
};

/** A message's fields: name to its declaration, e.g. `optional int32`. */
type Fields = Map<string, string>;

/**
 * Every `service/method` in the public protos and whether it only reads, and
 * the fields of every top-level message by its full name.
 */
function protoMethods(): {
  services: Set<string>;
  methods: Method[];
  messages: Map<string, Fields>;
} {
  const files = execFileSync("git", ["ls-files", PROTO_DIR], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => f.endsWith(".proto"));
  const services = new Set<string>();
  const methods: Method[] = [];
  const messages = new Map<string, Fields>();
  for (const file of files) {
    const text = read(file);
    const pkg = /^package ([\w.]+);/m.exec(text)?.[1];
    // A message is `message Name {}` or runs to the next `}` at line start.
    for (const message of text.matchAll(
      /^message (\w+) \{(\}|[\s\S]*?^\})/gm,
    )) {
      const fields: Fields = new Map();
      // A nested message's or enum's members are not this message's fields.
      const own = message[2].replace(
        /^( +)(?:message|enum) \w+ \{[\s\S]*?^\1\}/gm,
        "",
      );
      for (const field of own.matchAll(
        /^\s+((?:optional |repeated )?(?:map<[^>]+>|[\w.]+)) (\w+) = \d+/gm,
      )) {
        fields.set(field[2], field[1]);
      }
      messages.set(`${pkg}.${message[1]}`, fields);
    }
    for (const service of text.matchAll(/^service (\w+) \{([\s\S]*?)^\}/gm)) {
      const typeName = `${pkg}.${service[1]}`;
      services.add(typeName);
      // A method is `rpc Name(...) returns (...);` or the same with a `{ … }` body.
      for (const rpc of service[2].matchAll(
        /rpc (\w+)\(([^)]*)\)\s*returns\s*\(([^)]*)\)\s*(;|\{[\s\S]*?\n  \})/g,
      )) {
        // A type from another package is written with its package.
        const full = (type: string) =>
          type.includes(".") ? type.trim() : `${pkg}.${type.trim()}`;
        methods.push({
          key: `${typeName}/${rpc[1]}`,
          read: rpc[4].includes("NO_SIDE_EFFECTS"),
          name: rpc[1],
          request: full(rpc[2]),
          response: full(rpc[3]),
        });
      }
    }
  }
  return { services, methods, messages };
}

/**
 * What keeps a `List*` method from the one shape: no paging at all, or limit
 * and offset in the request with the items and total_size in the response.
 */
function listProblems(request: Fields, response: Fields): string[] {
  const found: string[] = [];
  for (const name of [...request.keys(), ...response.keys()]) {
    if (FOREIGN_PAGING_FIELDS.has(name)) {
      found.push(`has ${name}; page with limit and offset`);
    }
  }
  // A denylist of names misses the next variant (`has_more`, `next_offset`),
  // so the response is held to what it may carry: the items and their count.
  for (const [name, type] of response) {
    if (type.startsWith("repeated ") || name === "total_size") continue;
    if (FOREIGN_PAGING_FIELDS.has(name)) continue;
    found.push(`response has ${name}; it carries the items and total_size`);
  }
  const limit = request.get("limit");
  const offset = request.get("offset");
  if (limit === undefined && offset === undefined) return found;
  for (const [name, type] of [
    ["limit", limit],
    ["offset", offset],
  ] as const) {
    if (type !== "optional int32") {
      found.push(`request needs \`optional int32 ${name}\``);
    }
  }
  if (response.get("total_size") !== "int32") {
    found.push("response needs `int32 total_size`");
  }
  return found;
}

/** The string keys of `export const <name> = { … };`. */
function mapKeys(file: string, name: string): Set<string> {
  const text = read(file);
  const start = text.indexOf(`export const ${name}`);
  const end = text.indexOf("\n};", start);
  if (start === -1 || end === -1) throw new Error(`${file}: no ${name}`);
  return new Set(
    [...text.slice(start, end).matchAll(/^\s+"([\w./]+)":/gm)].map((m) => m[1]),
  );
}

function between(file: string, start: string, end: string) {
  const text = read(file);
  const from = text.indexOf(start);
  const to = from === -1 ? -1 : text.indexOf(end, from);
  if (to === -1) throw new Error(`${file}: no "${start}" block`);
  return text.slice(from + start.length, to);
}

/** The strings of `export const <name> = new Set([ … ]);`. */
function setEntries(file: string, name: string): Set<string> {
  const body = between(file, `${name} = new Set([`, "]);");
  return new Set([...body.matchAll(/"([\w./]+)"/g)].map((m) => m[1]));
}

const problems: string[] = [];

function same(label: string, actual: Set<string>, expected: Set<string>) {
  const missing = [...expected].filter((n) => !actual.has(n)).sort();
  const stale = [...actual].filter((n) => !expected.has(n)).sort();
  for (const name of missing) problems.push(`${label}: add ${name}`);
  for (const name of stale) problems.push(`${label}: remove ${name}`);
}

const { services, methods, messages } = protoMethods();
if (methods.length === 0)
  throw new Error(`No rpc methods found in ${PROTO_DIR}`);

same(
  `${SCOPE} RPC_SERVICE_GROUP`,
  mapKeys(SCOPE, "RPC_SERVICE_GROUP"),
  new Set([...services].filter((s) => !UNSCOPED_SERVICES.includes(s))),
);

const allMethods = new Set(methods.map((m) => m.key));
for (const key of mapKeys(SCOPE, "RPC_METHOD_GROUP")) {
  if (!allMethods.has(key)) {
    problems.push(`${SCOPE} RPC_METHOD_GROUP: remove ${key}`);
  }
}

// The `Get*`/`List*` fallback `requiredScopeFor` treats as a read.
const isReadName = (key: string) =>
  /^(Get|List)[A-Z]/.test(key.split("/")[1] ?? "");

const writeScopedReads = setEntries(SCOPE, "RPC_WRITE_SCOPED_READS");
for (const key of writeScopedReads) {
  const method = methods.find((m) => m.key === key);
  if (!method) {
    problems.push(`${SCOPE} RPC_WRITE_SCOPED_READS: remove ${key}`);
  } else if (method.read) {
    problems.push(
      `${SCOPE} RPC_WRITE_SCOPED_READS: ${key} must not be NO_SIDE_EFFECTS`,
    );
  } else if (!isReadName(key)) {
    // anything else is already write-scoped; listing it must not exempt a
    // mutation from tracking
    problems.push(
      `${SCOPE} RPC_WRITE_SCOPED_READS: ${key} is not a Get*/List* method`,
    );
  }
}

const mutating = new Set(
  methods
    .filter(
      (m) =>
        !m.read &&
        !(writeScopedReads.has(m.key) && isReadName(m.key)) &&
        !UNSCOPED_SERVICES.some((s) => m.key.startsWith(s)),
    )
    .map((m) => m.key),
);
const tracked = mapKeys(TRACKING, "RPC_EVENT_MAP");
const untracked = setEntries(TRACKING, "RPC_UNTRACKED_METHODS");
same(
  `${TRACKING} RPC_EVENT_MAP or RPC_UNTRACKED_METHODS`,
  new Set([...tracked, ...untracked]),
  mutating,
);
for (const key of untracked) {
  if (tracked.has(key)) {
    problems.push(`${TRACKING}: ${key} is tracked and listed as untracked`);
  }
}

const PAGINATION = "scripts/check-rpc.mts PAGINATION_EXCEPTIONS";
for (const method of methods) {
  if (!/^List[A-Z]/.test(method.name)) continue;
  const request = messages.get(method.request);
  const response = messages.get(method.response);
  if (!request || !response) {
    throw new Error(`${method.key}: request or response message not found`);
  }
  const found = listProblems(request, response);
  if (method.key in PAGINATION_EXCEPTIONS) {
    if (found.length === 0)
      problems.push(`${PAGINATION}: remove ${method.key}`);
    continue;
  }
  for (const problem of found) {
    problems.push(`${method.key}: ${problem} (apps/server/AGENTS.md)`);
  }
}
for (const key of Object.keys(PAGINATION_EXCEPTIONS)) {
  if (!allMethods.has(key)) problems.push(`${PAGINATION}: remove ${key}`);
}

if (problems.length > 0) {
  console.error("RPC maps or list methods are out of line:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `RPC maps match the protos (${services.size} services, ${methods.length} methods).`,
);
