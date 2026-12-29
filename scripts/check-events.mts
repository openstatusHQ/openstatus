/**
 * Fails when an audited mutation in `packages/services/src` is not accounted
 * for in docs/EVENTS.md: it records a webhook event, its entity has no event
 * family, or the function is listed as recording none on purpose.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SERVICES = "packages/services/src";
const CATALOG = "packages/webhook/src/events.ts";
const DOC = "docs/EVENTS.md";
// ONM-03 documents this entity before ONM-04 adds the device service verbs.
const PREDECLARED_ENTITIES = new Set(["oncall_device"]);

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

/** First column → second column of the table under `heading`. */
function table(md: string, heading: string): Map<string, string> {
  const start = md.indexOf(heading);
  if (start === -1) throw new Error(`${DOC} has no "${heading}" section`);
  const next = md.indexOf("\n## ", start + heading.length);
  const rows = new Map<string, string>();
  for (const row of md
    .slice(start, next === -1 ? undefined : next)
    .split("\n")) {
    const match = /^\| `(\w+)` \| (?:`(\w+)`)?/.exec(row);
    if (match) rows.set(match[1], match[2] ?? "");
  }
  return rows;
}

// `webhook.test` is sent on request, never recorded by a mutation.
const TEST_FAMILY = "webhook";

/** Families the catalog can deliver: `monitor` for `monitor.created`. */
function catalogFamilies(): Set<string> {
  const families = new Set<string>();
  for (const match of read(CATALOG).matchAll(/^\s+"(\w+)\.\w+": \{$/gm)) {
    if (match[1] !== TEST_FAMILY) families.add(match[1]);
  }
  return families;
}

type Audited = {
  file: string;
  name: string;
  entities: Set<string>;
  emits: boolean;
};

const DECL =
  /^(?:export )?(?:async )?function\*?\s*(\w+)|^(?:export )?const (\w+)\s*=/;
const ACTION = /\baction:\s*([^,]*),/g;
const EMITS = /\bemit(?:Events?|\w+Changed)\(/;

/** Top-level functions that pass a literal action to `emitAudit`. */
function auditedFunctions(): Audited[] {
  const files = execFileSync("git", ["ls-files", SERVICES], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.includes("__tests__") &&
        !f.endsWith(".test.ts") &&
        // tools call verbs; `audit/` holds `emitAudit` itself
        !f.includes("/agent-tools/") &&
        !f.includes("/audit/"),
    );
  const audited: Audited[] = [];
  for (const file of files) {
    const bodies: { name: string; lines: string[] }[] = [];
    for (const line of read(file).split("\n")) {
      const decl = DECL.exec(line);
      if (decl) bodies.push({ name: decl[1] ?? decl[2], lines: [] });
      bodies.at(-1)?.lines.push(line);
    }
    for (const { name, lines } of bodies) {
      const body = lines.join("\n");
      if (!body.includes("emitAudit(")) continue;
      const entities = new Set<string>();
      for (const action of body.matchAll(ACTION)) {
        for (const literal of action[1].matchAll(/"(\w+)\.\w+"/g)) {
          entities.add(literal[1]);
        }
      }
      audited.push({ file, name, entities, emits: EMITS.test(body) });
    }
  }
  return audited;
}

const md = read(DOC);
const withEvents = table(md, "## Audited entities with events");
const withoutEvents = table(md, "## Audited entities without events");
const exempt = table(md, "## Verbs that audit without an event");
const audited = auditedFunctions();
const problems: string[] = [];

const families = catalogFamilies();
const documented = new Set(withEvents.values());
for (const family of families) {
  if (!documented.has(family)) {
    problems.push(`with events: add a row for the \`${family}\` family`);
  }
}
for (const [entity, family] of withEvents) {
  if (!families.has(family)) {
    problems.push(
      `with events: \`${entity}\` names \`${family}\`, which ${CATALOG} does not have`,
    );
  }
  if (withoutEvents.has(entity)) {
    problems.push(`\`${entity}\` is in both entity tables`);
  }
}

const seenEntities = new Set<string>();
const silent = new Set<string>();
for (const fn of audited) {
  if (fn.entities.size === 0) {
    problems.push(
      `${fn.file}: \`${fn.name}\` calls emitAudit with no literal \`action: "<entity>.<verb>"\` this check can read. Write the action inline`,
    );
  }
  for (const entity of fn.entities) {
    seenEntities.add(entity);
    if (!withEvents.has(entity) && !withoutEvents.has(entity)) {
      problems.push(
        `${fn.file}: \`${fn.name}\` audits \`${entity}\`, which is in neither entity table. Add it to one`,
      );
    }
  }
  const covered = [...fn.entities].filter((e) => withEvents.has(e));
  if (covered.length === 0 || fn.emits) continue;
  silent.add(fn.name);
  if (!exempt.has(fn.name)) {
    problems.push(
      `${fn.file}: \`${fn.name}\` audits \`${covered.join("`, `")}\` and records no event. Call emitEvent on the same transaction, or list it under "Verbs that audit without an event" with the reason`,
    );
  }
}
for (const entity of [...withEvents.keys(), ...withoutEvents.keys()]) {
  if (!seenEntities.has(entity) && !PREDECLARED_ENTITIES.has(entity)) {
    problems.push(`\`${entity}\` is audited nowhere: remove its row`);
  }
}
for (const name of exempt.keys()) {
  if (!silent.has(name)) {
    problems.push(
      `without an event: remove \`${name}\`, it records an event or audits no entity with events`,
    );
  }
}

if (problems.length > 0) {
  console.error(`${DOC} is out of date:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `${DOC} matches the code (${audited.length} audited functions, ${families.size} event families).`,
);
