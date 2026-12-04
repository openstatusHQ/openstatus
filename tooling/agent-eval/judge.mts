/**
 * Blinded grading of every finished run by a second model.
 *
 * The judge sees the task and the diff under a random key. It never sees the
 * condition, the run id, the agent's own summary, or a change to an
 * instruction file.
 */

import { randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type EvalSpec,
  HARNESS,
  JUDGE_MODEL,
  type Plan,
  evalDir,
  readJson,
  sh,
  taskDir,
} from "./lib.mts";

export const INSTRUCTION_FILE =
  /(^|\/)(AGENTS|CLAUDE|DESIGN|REVIEW)\.md$|^\.agents\/|^\.claude\//;

export function blind(patch: string): string {
  const out: string[] = [];
  let keep = true;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      keep = !INSTRUCTION_FILE.test(line.split(" b/")[1] ?? "");
    }
    if (!keep || /^index [0-9a-f]+\.\.[0-9a-f]+/.test(line)) continue;
    out.push(
      line
        .replaceAll(/\/(?:Users|home)\/[\w./-]+/g, "<path>")
        .replaceAll(/\b[0-9a-f]{40}\b/g, "<sha>"),
    );
  }
  return out.join("\n");
}

export type Verdict = Record<string, number | string>;

/** Grade one patch. Null when the judge gave no parsable answer twice. */
export async function grade(
  spec: EvalSpec,
  task: string,
  patch: string,
  cwd: string,
): Promise<Verdict | null> {
  const read = (file: string) =>
    readFileSync(join(taskDir(task), file), "utf8");
  const prompt = `${read("judge.txt")}\n\n<task>\n${read("task.txt")}</task>\n\n<diff>\n${patch || "(empty diff: nothing was changed)"}\n</diff>\n`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await sh(
      "claude",
      [
        "-p",
        ...["--model", spec.judgeModel ?? JUDGE_MODEL],
        ...["--setting-sources", "project"],
        ...[
          "--strict-mcp-config",
          "--mcp-config",
          join(HARNESS, "no-mcp.json"),
        ],
        ...["--output-format", "json"],
      ],
      { cwd, input: prompt, timeoutMs: 10 * 60_000 },
    );
    try {
      const text = (JSON.parse(res.out) as { result: string }).result;
      return JSON.parse(
        text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
      ) as Verdict;
    } catch {
      // ask once more
    }
  }
  return null;
}

export function verdictTotal(verdict: Verdict | null): number | null {
  if (!verdict) return null;
  let total = 0;
  for (const value of Object.values(verdict)) {
    if (typeof value === "number") total += value;
  }
  return total;
}

export async function judgeRuns(spec: EvalSpec, plan: Plan): Promise<void> {
  const dir = join(evalDir(spec.name), "judge");
  // An empty folder: the judge has no repo to look around in.
  const empty = join(dir, "empty");
  mkdirSync(empty, { recursive: true });
  const keyFile = join(dir, "key.json");
  const key = readJson<Record<string, string>>(keyFile) ?? {};
  const runs = plan.assignments.filter((run) =>
    existsSync(join(evalDir(spec.name), "runs", run.id, "probe.json")),
  );
  for (const run of runs) key[run.id] ??= `j-${randomBytes(4).toString("hex")}`;
  writeFileSync(keyFile, JSON.stringify(key, null, 1));
  // Graded in random order, so position says nothing about condition.
  for (let i = runs.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [runs[i], runs[j]] = [runs[j], runs[i]];
  }
  for (const run of runs) {
    const dest = join(dir, `${key[run.id]}.json`);
    if (existsSync(dest)) continue;
    const patch = blind(
      readFileSync(
        join(evalDir(spec.name), "runs", run.id, "full.patch"),
        "utf8",
      ),
    );
    writeFileSync(join(dir, `${key[run.id]}.patch`), patch);
    const verdict = await grade(spec, run.task, patch, empty);
    if (verdict) writeFileSync(dest, JSON.stringify(verdict, null, 1));
    console.log(key[run.id], verdict ? "graded" : "FAILED, run judge again");
  }
}
