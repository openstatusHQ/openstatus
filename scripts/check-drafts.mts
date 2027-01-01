/**
 * Fails when the draftable verbs drift apart. For every `defineDraftable`
 * registration in packages/services/src/draft/registry.ts:
 *
 * - its row in docs/DRAFTS.md matches (verb, export, group, subject, notify);
 * - its export is in the lint rule's `DRAFTABLE_EXPORTS`, which keeps the
 *   rest of the package from importing the verb around the wrapper;
 * - the draft suite calls `describeDraftable("<verb>", …)`, and that helper
 *   still holds the five cases a draftable verb must pass.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REGISTRY = "packages/services/src/draft/registry.ts";
const SUITE = "packages/services/src/draft/__tests__/draft.test.ts";
const RULE = "tooling/oxlint/rules/services-draftable-through-wrapper.js";
const DOC = "docs/DRAFTS.md";
const HEADING = "## Draftable verbs";

/** The cases `describeDraftable` runs for each verb, by test name. */
const REQUIRED_CASES = [
  "a draft credential's call stores a draft and writes nothing public",
  "the verb itself refuses a draft credential",
  "the draft can be edited",
  "publishing produces the same rows and events as a direct call",
  "a stale or expired draft is refused",
];

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

type Row = {
  verb: string;
  exportName: string;
  group: string;
  subject: string;
  notify: string;
};

function registered(source: string): Row[] {
  const exports = new Map<string, string>();
  for (const [, name, constant] of source.matchAll(
    /export const (\w+) = draftable\((\w+)\);/g,
  )) {
    exports.set(constant, name);
  }
  const rows: Row[] = [];
  for (const [, constant, body] of source.matchAll(
    /const (\w+) = defineDraftable\(\{([\s\S]*?)\n\}\);/g,
  )) {
    const field = (name: string) =>
      new RegExp(`^  ${name}: "([^"]+)"`, "m").exec(body)?.[1];
    const verb = field("verb");
    const group = field("group");
    if (!verb || !group) {
      throw new Error(`${REGISTRY}: ${constant} has no literal verb or group`);
    }
    const subject =
      /^  subject: \{\s*type: "(\w+)",\s*field: "(\w+)"\s*\}/m.exec(body);
    if (!subject && !/^  subject: null,/m.test(body)) {
      throw new Error(`${REGISTRY}: ${constant} has no readable subject`);
    }
    rows.push({
      verb,
      exportName: exports.get(constant) ?? "(not exported through draftable())",
      group,
      subject: subject ? `\`${subject[1]}\` (\`${subject[2]}\`)` : "a new row",
      notify: /^  notify:/m.test(body) ? "yes" : "no",
    });
  }
  return rows;
}

function documented(md: string): Row[] {
  const start = md.indexOf(HEADING);
  if (start === -1) throw new Error(`${DOC} has no "${HEADING}" section`);
  const next = md.indexOf("\n## ", start + HEADING.length);
  const rows: Row[] = [];
  for (const line of md
    .slice(start, next === -1 ? undefined : next)
    .split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const verb = /^`([\w.]+)`$/.exec(cells[1] ?? "")?.[1];
    if (!verb) continue;
    rows.push({
      verb,
      exportName: (cells[2] ?? "").replaceAll("`", ""),
      group: (cells[3] ?? "").replaceAll("`", ""),
      subject: cells[4] ?? "",
      notify: cells[5] ?? "",
    });
  }
  return rows;
}

const problems: string[] = [];
const registry = registered(read(REGISTRY));
if (registry.length === 0) {
  throw new Error(`${REGISTRY}: no defineDraftable registration found`);
}
const doc = new Map(documented(read(DOC)).map((row) => [row.verb, row]));

const cell = (row: Row) =>
  `| \`${row.verb}\` | \`${row.exportName}\` | \`${row.group}\` | ${row.subject} | ${row.notify} |`;
for (const row of registry) {
  const listed = doc.get(row.verb);
  if (!listed) {
    problems.push(`${DOC}: add ${cell(row)} …`);
  } else if (cell(listed) !== cell(row)) {
    problems.push(
      `${DOC}: the row of \`${row.verb}\` should start ${cell(row)}`,
    );
  }
  doc.delete(row.verb);
}
for (const verb of doc.keys()) {
  problems.push(`${DOC}: remove \`${verb}\`, which is not registered`);
}

const ruleSource = read(RULE);
const listed = /DRAFTABLE_EXPORTS = \[([^\]]*)\]/.exec(ruleSource)?.[1];
if (listed === undefined) {
  throw new Error(`${RULE} has no DRAFTABLE_EXPORTS list`);
}
const guarded = new Set([...listed.matchAll(/"(\w+)"/g)].map((m) => m[1]));
for (const row of registry) {
  if (!guarded.delete(row.exportName)) {
    problems.push(`${RULE}: add "${row.exportName}" to DRAFTABLE_EXPORTS`);
  }
}
for (const name of guarded) {
  problems.push(`${RULE}: remove "${name}" from DRAFTABLE_EXPORTS`);
}

const suite = read(SUITE);
const helperStart = suite.indexOf("function describeDraftable");
const helperEnd = suite.indexOf("\n}\n", helperStart);
if (helperStart === -1 || helperEnd === -1) {
  throw new Error(`${SUITE} has no describeDraftable helper`);
}
const helper = suite.slice(helperStart, helperEnd);
for (const name of REQUIRED_CASES) {
  if (!helper.includes(`test(${JSON.stringify(name)},`)) {
    problems.push(`${SUITE}: describeDraftable must run the case "${name}"`);
  }
}
const covered = new Set(
  [...suite.matchAll(/^describeDraftable\("([\w.]+)",/gm)].map((m) => m[1]),
);
for (const row of registry) {
  if (!covered.has(row.verb)) {
    problems.push(
      `${SUITE}: add describeDraftable("${row.verb}", …) so the verb runs the ${REQUIRED_CASES.length} required cases`,
    );
  }
}

if (problems.length > 0) {
  console.error("The draftable verbs are out of step:");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(
  `Draftable verbs match (${registry.length} verbs: docs, lint rule, ${REQUIRED_CASES.length} required cases each).`,
);
