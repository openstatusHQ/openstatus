/**
 * Fails when the hand-kept RPC maps drift from the proto services: every
 * public service has a scope group in `RPC_SERVICE_GROUP`, every mutating
 * method has an analytics entry in `RPC_EVENT_MAP` or is listed in
 * `RPC_UNTRACKED_METHODS`, and every `RPC_WRITE_SCOPED_READS` entry is a
 * `Get*`/`List*` method the proto does not mark `NO_SIDE_EFFECTS` (Connect
 * would otherwise serve it over GET).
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

type Method = { key: string; read: boolean };

/** Every `service/method` in the public protos, and whether it only reads. */
function protoMethods(): { services: Set<string>; methods: Method[] } {
  const files = execFileSync("git", ["ls-files", PROTO_DIR], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => f.endsWith(".proto"));
  const services = new Set<string>();
  const methods: Method[] = [];
  for (const file of files) {
    const text = read(file);
    const pkg = /^package ([\w.]+);/m.exec(text)?.[1];
    for (const service of text.matchAll(/^service (\w+) \{([\s\S]*?)^\}/gm)) {
      const typeName = `${pkg}.${service[1]}`;
      services.add(typeName);
      // A method is `rpc Name(...) returns (...);` or the same with a `{ … }` body.
      for (const rpc of service[2].matchAll(
        /rpc (\w+)\([^)]*\)\s*returns\s*\([^)]*\)\s*(;|\{[\s\S]*?\n  \})/g,
      )) {
        methods.push({
          key: `${typeName}/${rpc[1]}`,
          read: rpc[2].includes("NO_SIDE_EFFECTS"),
        });
      }
    }
  }
  return { services, methods };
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

const { services, methods } = protoMethods();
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

if (problems.length > 0) {
  console.error("RPC maps are out of date:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `RPC maps match the protos (${services.size} services, ${methods.length} methods).`,
);
