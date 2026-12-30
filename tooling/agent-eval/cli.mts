/**
 * Measures whether a piece of agent-facing text changes what an agent builds.
 *
 *   pnpm agent-eval plan <eval>       snapshot the conditions, draw the run order
 *   pnpm agent-eval selftest <eval>   prove the probes and the isolation, no agent runs
 *   pnpm agent-eval run <eval>        the agent runs and their probes
 *   pnpm agent-eval judge <eval>      blinded grading by a second model
 *   pnpm agent-eval score <eval>      leak audit, scorecard, and the rule's verdict
 *   pnpm agent-eval reprobe <eval>    grade the saved patches again after a probe fix
 *   pnpm agent-eval clean <eval>      remove the clones and the snapshot refs
 *
 * `<eval>` names a file in `evals/`. The procedure, and when an eval is worth
 * its cost, is in .agents/skills/agent-eval/SKILL.md.
 *
 * Runs on node's native type stripping, so it needs no build step.
 */

import { randomInt } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { type Audit, auditRun } from "./audit.mts";
import {
  canary,
  createClone,
  harvest,
  installDependencies,
  removeClone,
  resetClone,
  runAgent,
  runProbe,
} from "./clone.mts";
import {
  type Verdict,
  blind,
  grade,
  judgeRuns,
  verdictTotal,
} from "./judge.mts";
import {
  type Assignment,
  type EvalSpec,
  FREE_GB_PER_RUN,
  HOME,
  MAX_CONCURRENCY,
  type Plan,
  cloneDir,
  evalDir,
  freeGb,
  git,
  loadProbe,
  median,
  readJson,
  readSpec,
  sh,
  specHash,
  taskDir,
} from "./lib.mts";
import { buildSnapshots, snapshotDirs, snapshotFile } from "./snapshot.mts";

type SelfTest = { hash: string; passed: boolean };

const [command, name, ...flags] = process.argv.slice(2);
const flag = (key: string) =>
  flags.find((f) => f.startsWith(`--${key}=`))?.split("=")[1];

function fail(message: string): never {
  console.error(`agent-eval: ${message}`);
  process.exit(1);
}

function loadPlan(spec: EvalSpec): Plan {
  const plan = readJson<Plan>(join(evalDir(spec.name), "plan.json"));
  if (!plan) fail(`no plan yet: pnpm agent-eval plan ${spec.name}`);
  return plan;
}

/** True when the spec, a task, a probe or a rubric changed after the plan. */
const changedSincePlan = (spec: EvalSpec, plan: Plan) =>
  specHash(spec) !== plan.hash;

function requireUnchanged(spec: EvalSpec, plan: Plan) {
  if (changedSincePlan(spec, plan)) {
    fail(
      `the eval, a task or a probe changed after the plan was drawn. Plan again (pnpm agent-eval plan ${spec.name} --replan=yes discards its runs).`,
    );
  }
}

function requireDisk(runs: number) {
  mkdirSync(HOME, { recursive: true });
  const free = freeGb(HOME);
  if (free < runs * FREE_GB_PER_RUN) {
    fail(
      `${free.toFixed(1)} GB free at ${HOME}; ${runs} concurrent run(s) need ${runs * FREE_GB_PER_RUN} GB.`,
    );
  }
}

function plan(spec: EvalSpec) {
  const dir = evalDir(spec.name);
  if (existsSync(join(dir, "plan.json"))) {
    if (flag("replan") !== "yes") {
      fail(
        `${spec.name} already has a plan; --replan=yes discards it and its runs.`,
      );
    }
    rmSync(dir, { recursive: true, force: true });
  }
  mkdirSync(dir, { recursive: true });
  const { base, snapshots } = buildSnapshots(spec);
  const cells: Omit<Assignment, "id">[] = [];
  for (const task of spec.tasks) {
    for (const cond of Object.keys(spec.conditions)) {
      for (let i = 0; i < spec.replicates; i++) cells.push({ task, cond });
    }
  }
  // Random order: runs go one after another, and time of day must not line up
  // with condition.
  for (let i = cells.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const assignments = cells.map((cell, i) => ({
    id: `r${String(i + 1).padStart(2, "0")}`,
    ...cell,
  }));
  const drawn: Plan = { hash: specHash(spec), base, snapshots, assignments };
  writeFileSync(join(dir, "plan.json"), JSON.stringify(drawn, null, 1));
  console.log(`${spec.name}: ${spec.question}`);
  console.log(
    `${assignments.length} runs planned from ${base.slice(0, 9)}; rule: "${spec.rule.treatment}" must lead "${spec.rule.control}" by ${spec.rule.minLead}.`,
  );
  console.log(`Next: pnpm agent-eval selftest ${spec.name}`);
}

/** Each condition's session is given exactly the text its snapshot holds. */
async function checkIsolation(spec: EvalSpec, plan: Plan): Promise<string[]> {
  const problems: string[] = [];
  for (const cond of Object.keys(spec.conditions)) {
    const clone = cloneDir(spec.name, `canary-${cond}`);
    const log = join(evalDir(spec.name), "selftest.log");
    let offered: { skills: string[]; quoted: string };
    try {
      await createClone(clone, spec, cond, log);
      offered = await canary(clone);
    } finally {
      await removeClone(clone);
    }
    const { skills, quoted } = offered;
    const commit = plan.snapshots[cond];
    const present = snapshotDirs(commit, ".agents/skills");
    for (const skill of present) {
      if (!skills.includes(skill)) {
        problems.push(
          `${cond}: skill "${skill}" is in the snapshot but was not offered`,
        );
      }
    }
    for (const skill of snapshotDirs(plan.snapshots.base, ".agents/skills")) {
      if (!present.includes(skill) && skills.includes(skill)) {
        problems.push(`${cond}: removed skill "${skill}" was offered anyway`);
      }
    }
    // The session quotes the first sentence of AGENTS.md; the snapshot knows it.
    const squash = (text: string) => text.replaceAll(/[\s"'`*>]+/g, " ").trim();
    const root = squash(
      (snapshotFile(commit, "AGENTS.md") ?? "")
        .split("\n")
        .filter((line) => !line.startsWith("#"))
        .join(" "),
    );
    const answer = squash(quoted);
    if (root && !(answer.length >= 15 && root.startsWith(answer))) {
      problems.push(
        `${cond}: the session did not have the root instructions (it answered "${quoted.slice(0, 80)}")`,
      );
    }
    console.log(
      `  isolation ${cond}: offered ${skills.filter((skill) => present.includes(skill)).length} of ${present.length} snapshot skill(s)`,
    );
  }
  return problems;
}

/**
 * A probe is trusted only after it grades known answers correctly: the
 * untouched tree fails what it should, every `good*.patch` passes everything,
 * and each `bad-*.patch` fails the keys `expected.json` names.
 */
async function checkProbes(spec: EvalSpec, task: string): Promise<string[]> {
  const problems: string[] = [];
  const refs = join(taskDir(task), "references");
  const expected =
    readJson<{
      untouched: { pass: string[] };
      bad?: Record<string, { fail: string[] }>;
    }>(join(refs, "expected.json")) ??
    fail(`${task}: references/expected.json is missing`);
  if (!existsSync(join(refs, "good.patch"))) {
    fail(`${task}: references/good.patch is missing`);
  }
  const { points } = await loadProbe(task);
  // A misspelled key would make its check pass vacuously.
  const named = [
    ...expected.untouched.pass,
    ...Object.values(expected.bad ?? {}).flatMap((bad) => bad.fail),
  ];
  for (const key of named) {
    if (!(key in points)) {
      problems.push(`${task}: expected.json names unknown probe "${key}"`);
    }
  }
  const goods = readdirSync(refs).filter(
    (file) => file.startsWith("good") && file.endsWith(".patch"),
  );
  const clone = cloneDir(spec.name, `selftest-${task}`);
  const out = join(evalDir(spec.name), "selftest", task);
  mkdirSync(out, { recursive: true });
  try {
    await createClone(clone, spec, "base", join(out, "setup.log"));
    await installDependencies(clone, join(out, "setup.log"));

    const probeWith = async (patch: string | null) => {
      await resetClone(clone);
      if (patch) {
        const applied = await sh("git", ["apply", join(refs, patch)], {
          cwd: clone,
        });
        if (applied.code !== 0) {
          problems.push(
            `${task}: ${patch} no longer applies to HEAD; refresh the reference`,
          );
          return null;
        }
      }
      return runProbe(clone, task, out);
    };

    const untouched = await probeWith(null);
    for (const key of Object.keys(points)) {
      const want = expected.untouched.pass.includes(key);
      if (untouched && untouched[key] !== want) {
        problems.push(
          `${task}: on the untouched tree "${key}" ${want ? "fails but should pass" : "passes, so it measures nothing"}`,
        );
      }
    }
    for (const patch of goods) {
      const good = await probeWith(patch);
      for (const key of Object.keys(points)) {
        if (good && !good[key]) {
          problems.push(`${task}: ${patch} fails "${key}", a false negative`);
        }
      }
    }
    for (const [patch, { fail: keys }] of Object.entries(expected.bad ?? {})) {
      const bad = await probeWith(patch);
      for (const key of keys) {
        if (bad?.[key]) {
          problems.push(`${task}: ${patch} passes "${key}", a false positive`);
        }
      }
    }
    // The rubric has to parse too; one judge call on the good reference.
    const verdict = await grade(
      spec,
      task,
      blind(readFileSync(join(refs, "good.patch"), "utf8")),
      out,
    );
    if (!verdict)
      problems.push(`${task}: the judge returned no parsable verdict`);
    console.log(
      `  probes ${task}: untouched, ${goods.length} good and ${Object.keys(expected.bad ?? {}).length} bad reference(s) graded; judge gave good.patch ${verdictTotal(verdict)}`,
    );
  } finally {
    await removeClone(clone);
  }
  return problems;
}

async function selftest(spec: EvalSpec) {
  const drawn = loadPlan(spec);
  requireUnchanged(spec, drawn);
  requireDisk(1);
  const problems = await checkIsolation(spec, drawn);
  for (const task of spec.tasks)
    problems.push(...(await checkProbes(spec, task)));
  const result: SelfTest = { hash: drawn.hash, passed: problems.length === 0 };
  writeFileSync(
    join(evalDir(spec.name), "selftest.json"),
    JSON.stringify({ ...result, problems }, null, 1),
  );
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  FAIL ${problem}`);
    fail("the self-test failed; no agent run is allowed until it passes.");
  }
  console.log(`Self-test passed. Next: pnpm agent-eval run ${spec.name}`);
}

async function replicate(spec: EvalSpec, run: Assignment) {
  const out = join(evalDir(spec.name), "runs", run.id);
  type Meta = {
    finished?: string;
    minutes?: number;
    timedOut?: boolean;
    agentExit?: number | null;
  };
  if (readJson<Meta>(join(out, "meta.json"))?.finished) return;
  requireDisk(1);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const clone = cloneDir(spec.name, run.id);
  const meta: Meta = {};
  try {
    await createClone(clone, spec, run.cond, join(out, "setup.log"));
    await installDependencies(clone, join(out, "setup.log"));
    const started = Date.now();
    const agent = await runAgent(
      clone,
      spec,
      run.task,
      join(out, "transcript.jsonl"),
    );
    meta.agentExit = agent.code;
    meta.timedOut = agent.timedOut;
    meta.minutes = +((Date.now() - started) / 60_000).toFixed(1);
    // Harvest before a probe touches the tree.
    await harvest(clone, out);
    await runProbe(clone, run.task, out);
    meta.finished = new Date().toISOString();
    writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 1));
  } finally {
    // The patch, the transcript and the probe result are what gets graded.
    await removeClone(clone);
  }
  console.log(
    `${run.id} done in ${meta.minutes} min${meta.timedOut ? " (timed out)" : ""}`,
  );
}

async function run(spec: EvalSpec) {
  const drawn = loadPlan(spec);
  requireUnchanged(spec, drawn);
  const tested = readJson<SelfTest>(join(evalDir(spec.name), "selftest.json"));
  if (!tested?.passed || tested.hash !== drawn.hash) {
    fail(`run the self-test first: pnpm agent-eval selftest ${spec.name}`);
  }
  const requested = Number(flag("concurrency") ?? 1);
  if (!Number.isInteger(requested) || requested < 1) {
    fail("--concurrency must be a positive whole number");
  }
  const workers = Math.min(MAX_CONCURRENCY, requested);
  requireDisk(workers);
  let next = 0;
  // Finished runs are skipped, so this can be started again after an interruption.
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < drawn.assignments.length) {
        await replicate(spec, drawn.assignments[next++]);
      }
    }),
  );
  console.log(`All runs finished. Next: pnpm agent-eval judge ${spec.name}`);
}

const dirSets = new Map<string, Set<string>>();
/** Every directory in a snapshot, for the audit to tell a failed `cd`. */
function snapshotDirSet(commit: string): Set<string> {
  let dirs = dirSets.get(commit);
  if (!dirs) {
    dirs = new Set(
      git(["ls-tree", "-r", "-d", "--name-only", commit])
        .split("\n")
        .filter(Boolean),
    );
    dirSets.set(commit, dirs);
  }
  return dirs;
}

async function score(spec: EvalSpec) {
  const drawn = loadPlan(spec);
  const dir = evalDir(spec.name);
  const key =
    readJson<Record<string, string>>(join(dir, "judge", "key.json")) ?? {};
  const audits: Audit[] = [];
  const rows = [];
  for (const assignment of drawn.assignments) {
    const out = join(dir, "runs", assignment.id);
    const probe = readJson<Record<string, boolean>>(join(out, "probe.json"));
    if (!probe)
      fail(
        `${assignment.id} has not finished: pnpm agent-eval run ${spec.name}`,
      );
    const verdict = readJson<Verdict>(
      join(dir, "judge", `${key[assignment.id]}.json`),
    );
    if (!verdict)
      fail(
        `${assignment.id} is not graded: pnpm agent-eval judge ${spec.name}`,
      );
    const { points } = await loadProbe(assignment.task);
    const auto = Object.entries(points).reduce(
      (sum, [k, value]) => sum + (probe[k] ? value : 0),
      0,
    );
    const judge = verdictTotal(verdict) ?? 0;
    const audit = auditRun(
      spec,
      assignment,
      snapshotDirSet(drawn.snapshots[assignment.cond]),
    );
    if (audit) audits.push(audit);
    rows.push({
      ...assignment,
      auto,
      judge,
      total: auto + judge,
      failed: Object.keys(points).filter((k) => !probe[k]),
      minutes: readJson<{ minutes: number }>(join(out, "meta.json"))?.minutes,
      notes: verdict.notes,
    });
  }
  const card: Record<string, Record<string, unknown>> = {};
  for (const task of spec.tasks) {
    for (const cond of Object.keys(spec.conditions)) {
      const cell = rows.filter((row) => row.task === task && row.cond === cond);
      card[`${task} / ${cond}`] = {
        runs: cell.map((row) => row.total).join(", "),
        median: median(cell.map((row) => row.total)),
        auto: median(cell.map((row) => row.auto)),
        judge: median(cell.map((row) => row.judge)),
        minutes: median(cell.map((row) => row.minutes)),
      };
    }
  }
  const { treatment, control, minLead } = spec.rule;
  const leads = spec.tasks.map((task) => {
    const of = (cond: string) => Number(card[`${task} / ${cond}`].median);
    return { task, lead: of(treatment) - of(control) };
  });
  const leaks = audits.flatMap((audit) =>
    audit.leaks.map((leak) => `${audit.id}: ${leak}`),
  );
  const postHoc = changedSincePlan(spec, drawn);
  // Every task has to show the lead; a leak voids the comparison entirely.
  const keep =
    leaks.length > 0 ? null : leads.every(({ lead }) => lead >= minLead);
  const under = [
    ...(spec.conditions[control].remove ?? []),
    ...Object.entries(spec.conditions[control].dropLines ?? {}).map(
      ([file, pattern]) => `the lines of ${file} matching /${pattern}/`,
    ),
  ];
  const instructionFiles = git([
    "ls-tree",
    "-r",
    "--name-only",
    drawn.snapshots.base,
  ])
    .split("\n")
    .filter(
      (path) =>
        /(^|\/)(AGENTS|CLAUDE|REVIEW|DESIGN|SKILL)\.md$/.test(path) &&
        !path.startsWith(".agents/skills/agent-eval/"),
    );
  const neverOpened = instructionFiles.filter(
    (path) =>
      !audits.some(
        (audit) =>
          audit.opened.includes(path) ||
          audit.skillsInvoked.some(
            (skill) => path === `.agents/skills/${skill}/SKILL.md`,
          ),
      ),
  );
  writeFileSync(
    join(dir, "scorecard.json"),
    JSON.stringify(
      { card, leads, keep, postHoc, leaks, neverOpened, rows, audits },
      null,
      1,
    ),
  );

  console.log(`${spec.name}: ${spec.question}`);
  console.table(card);
  for (const row of rows) {
    console.log(
      `${row.id} ${row.task} ${row.cond}: ${row.total} (auto ${row.auto}, judge ${row.judge}) missed [${row.failed.join(", ")}] ${row.notes ?? ""}`,
    );
  }
  console.log(`\nNever opened by any run: ${neverOpened.join(", ") || "none"}`);
  if (leaks.length > 0) {
    console.log(
      `\nLEAKS, the comparison is not valid:\n  ${leaks.join("\n  ")}`,
    );
  }
  if (postHoc) {
    console.log(
      "\nPOST-HOC: the eval, a task or a probe changed after the plan was drawn. Report both this result and the one before the change.",
    );
  }
  for (const { task, lead } of leads) {
    console.log(
      `\n${task}: "${treatment}" leads "${control}" by ${lead} (needs ${minLead}).`,
    );
  }
  if (keep === null) {
    console.log(
      "Verdict: none, because a run leaked. Fix the cause and run again.",
    );
    process.exit(1);
  }
  console.log(
    `Verdict: ${keep ? "KEEP" : "DROP"} ${under.join(", ") || `what "${control}" removes`}.`,
  );
}

/**
 * Grade the saved patches again after a probe was corrected. The first result
 * is kept beside the new one, and `score` marks the outcome post-hoc.
 */
async function reprobe(spec: EvalSpec) {
  const drawn = loadPlan(spec);
  requireDisk(1);
  const failed: string[] = [];
  for (const cond of Object.keys(spec.conditions)) {
    const runs = drawn.assignments.filter((a) => a.cond === cond);
    const clone = cloneDir(spec.name, `reprobe-${cond}`);
    const log = join(evalDir(spec.name), "reprobe.log");
    try {
      await createClone(clone, spec, cond, log);
      await installDependencies(clone, log);
      for (const assignment of runs) {
        const out = join(evalDir(spec.name), "runs", assignment.id);
        const first = join(out, "probe.as-planned.json");
        if (!existsSync(join(out, "full.patch"))) continue;
        if (!existsSync(first)) copyFileSync(join(out, "probe.json"), first);
        await resetClone(clone);
        const applied = await sh(
          "git",
          ["apply", "--allow-empty", join(out, "full.patch")],
          { cwd: clone, log },
        );
        // Probing the untouched snapshot would score it as the agent's work.
        if (applied.code !== 0) {
          failed.push(assignment.id);
          continue;
        }
        await runProbe(clone, assignment.task, out);
        console.log(`${assignment.id} probed again`);
      }
    } finally {
      await removeClone(clone);
    }
  }
  if (failed.length > 0) {
    fail(
      `the saved patch of ${failed.join(", ")} did not apply; their earlier probe results stand. See ${join(evalDir(spec.name), "reprobe.log")}.`,
    );
  }
  console.log(`Next: pnpm agent-eval score ${spec.name}`);
}

async function clean(spec: EvalSpec) {
  const clones = join(HOME, "clones");
  if (existsSync(clones)) {
    for (const entry of readdirSync(clones)) {
      if (entry.startsWith(`${spec.name}-`)) {
        await removeClone(join(clones, entry));
      }
    }
  }
  const refs = git([
    "for-each-ref",
    "--format=%(refname)",
    `refs/agent-eval/${spec.name}/`,
  ]);
  for (const ref of refs.split("\n").filter(Boolean))
    git(["update-ref", "-d", ref]);
  console.log(
    `Removed the clones and snapshot refs of ${spec.name}. Results stay in ${evalDir(spec.name)}.`,
  );
}

if (!command || !name) {
  fail(
    "usage: pnpm agent-eval <plan|selftest|run|judge|score|reprobe|clean> <eval>",
  );
}
const spec = readSpec(name);
if (command === "plan") plan(spec);
else if (command === "selftest") await selftest(spec);
else if (command === "run") await run(spec);
else if (command === "judge") {
  const drawn = loadPlan(spec);
  requireUnchanged(spec, drawn);
  await judgeRuns(spec, drawn);
  console.log(`Next: pnpm agent-eval score ${spec.name}`);
} else if (command === "score") await score(spec);
else if (command === "reprobe") await reprobe(spec);
else if (command === "clean") await clean(spec);
else fail(`unknown command "${command}"`);
