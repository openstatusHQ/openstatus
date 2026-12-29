/**
 * Fails when the entity table in docs/AUDIT_LOGS.md drifts from the code: the
 * audit catalog, the actions `packages/services/src` emits, and the fields
 * `emitAudit` redacts.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOC = "docs/AUDIT_LOGS.md";
const SERVICES = "packages/services/src";
const CATALOG = "packages/db/src/schema/audit_logs/validation.ts";
const REDACT = "packages/services/src/audit/redact.ts";
const HEADING = "## Entities";
// ONM-03 lands this audit contract before ONM-04 adds the device service verbs.
const PREDECLARED_ENTITIES = new Set(["oncall_device"]);

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");
const words = (cell: string) =>
  [...cell.matchAll(/`(\w+)`/g)].map((m) => m[1]).sort();

type Row = { verbs: string[]; redacted: string[] };

function documented(): Map<string, Row> {
  const md = read(DOC);
  const start = md.indexOf(HEADING);
  if (start === -1) throw new Error(`${DOC} has no "${HEADING}" section`);
  const next = md.indexOf("\n## ", start + HEADING.length);
  const rows = new Map<string, Row>();
  for (const line of md
    .slice(start, next === -1 ? undefined : next)
    .split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    const entity = /^`(\w+)`$/.exec(cells[1] ?? "");
    if (!entity) continue;
    if (rows.has(entity[1])) {
      throw new Error(`${DOC} has two rows for \`${entity[1]}\``);
    }
    rows.set(entity[1], {
      verbs: words(cells[2] ?? ""),
      redacted: words(cells[3] ?? ""),
    });
  }
  return rows;
}

/** entity → verbs, from every `"<entity>.<verb>"` the pattern captures. */
function actions(source: string, pattern: RegExp): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const match of source.matchAll(pattern)) {
    const verbs = found.get(match[1]) ?? new Set<string>();
    verbs.add(match[2]);
    found.set(match[1], verbs);
  }
  return found;
}

function emitted(): Map<string, Set<string>> {
  const files = execFileSync("git", ["ls-files", SERVICES], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.includes("__tests__") &&
        !f.endsWith(".test.ts"),
    );
  // An action is a literal, or a ternary of literals, after `action:`.
  const source = files
    .map(read)
    .flatMap((text) => [...text.matchAll(/\baction:\s*([^,]*),/g)])
    .map((m) => m[1])
    .join("\n");
  return actions(source, /"(\w+)\.(\w+)"/g);
}

function redacted(): Map<string, string[]> {
  const source = read(REDACT);
  const start = source.indexOf("const SECRET_FIELDS");
  const end = source.indexOf("\n};", start);
  if (start === -1 || end === -1) {
    throw new Error(
      `${REDACT} has no SECRET_FIELDS object this check can read`,
    );
  }
  const fields = new Map<string, string[]>();
  for (const m of source
    .slice(start, end)
    .matchAll(/^\s+(\w+): \[([^\]]*)\]/gm)) {
    fields.set(m[1], [...m[2].matchAll(/"(\w+)"/g)].map((f) => f[1]).sort());
  }
  return fields;
}

const rows = documented();
const catalog = actions(read(CATALOG), /\baction\(\s*"(\w+)\.(\w+)"/g);
const inCode = emitted();
const secrets = redacted();
const problems: string[] = [];
const same = (a: string[], b: string[]) => a.join(" ") === b.join(" ");

for (const [entity, verbs] of catalog) {
  const row = rows.get(entity);
  const expected = [...verbs].sort();
  if (!row) {
    problems.push(`add a row for \`${entity}\` (${expected.join(", ")})`);
  } else if (!same(row.verbs, expected)) {
    problems.push(
      `\`${entity}\`: the catalog has ${expected.join(", ")}, the row says ${row.verbs.join(", ") || "nothing"}`,
    );
  }
  for (const verb of expected) {
    const notImplementedYet =
      PREDECLARED_ENTITIES.has(entity) && !inCode.has(entity);
    if (!inCode.get(entity)?.has(verb) && !notImplementedYet) {
      problems.push(
        `\`${entity}.${verb}\` is in the catalog and emitted nowhere in ${SERVICES}: remove the variant`,
      );
    }
  }
}
for (const [entity, verbs] of inCode) {
  for (const verb of verbs) {
    if (!catalog.get(entity)?.has(verb)) {
      problems.push(`\`${entity}.${verb}\` is emitted and not in ${CATALOG}`);
    }
  }
}
for (const [entity, row] of rows) {
  if (!catalog.has(entity)) {
    problems.push(
      `remove the row for \`${entity}\`: the catalog has no such entity`,
    );
  }
  const expected = secrets.get(entity) ?? [];
  if (!same(row.redacted, expected)) {
    problems.push(
      `\`${entity}\`: ${REDACT} redacts ${expected.join(", ") || "nothing"}, the row says ${row.redacted.join(", ") || "nothing"}`,
    );
  }
}
for (const entity of secrets.keys()) {
  if (!rows.has(entity)) {
    problems.push(`${REDACT} redacts \`${entity}\`, which has no row`);
  }
}

if (problems.length > 0) {
  console.error(`${DOC} is out of date:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `${DOC} matches the code (${catalog.size} entities, ${[...catalog.values()].reduce((n, v) => n + v.size, 0)} actions).`,
);
