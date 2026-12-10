/**
 * One isolated copy of the repo per run, and what happens in it: the agent, the
 * harvest of its diff, and the task's probe.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  AGENT_MODEL,
  CANARY_MODEL,
  type EvalSpec,
  HARNESS,
  REPO_ROOT,
  loadProbe,
  sh,
  taskDir,
} from "./lib.mts";
import { snapshotRef } from "./snapshot.mts";

const NO_MCP = join(HARNESS, "no-mcp.json");

// Identical in every condition. Wide enough to build, test and run the dev
// stack; no web tools and no git command that writes.
const ALLOWED_TOOLS = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Skill",
  "Agent",
  "Task",
  "TodoWrite",
  ...[
    "pnpm",
    "npx",
    "node",
    "turbo",
    "go",
    "sqld",
    "agent-browser",
    "git status",
    "git diff",
    "git log",
    "git show",
    "git ls-files",
    "git grep",
    "git rev-parse",
    "git merge-base",
    "ls",
    "cat",
    "head",
    "tail",
    "sed",
    "awk",
    "grep",
    "rg",
    "find",
    "wc",
    "sort",
    "uniq",
    "cut",
    "tr",
    "echo",
    "printf",
    "mkdir",
    "cp",
    "mv",
    "touch",
    "rm",
    "test",
    "true",
    "pwd",
    "which",
    "jq",
    "diff",
    "tee",
    "sleep",
    "lsof",
    "kill",
    "date",
    "basename",
    "dirname",
  ].map((command) => `Bash(${command}:*)`),
];

const HEADLESS = [
  "-p",
  // Project settings only: the maintainer's own skills, hooks and memory stay out.
  ...["--setting-sources", "project"],
  ...["--strict-mcp-config", "--mcp-config", NO_MCP],
];

/**
 * An independent repository holding one parentless snapshot. Never a git
 * worktree: a worktree shares the main checkout's `.claude`, which put every
 * skill into every condition the first time this was tried.
 */
export async function createClone(
  clone: string,
  spec: EvalSpec,
  cond: string,
  log: string,
): Promise<void> {
  rmSync(clone, { recursive: true, force: true });
  mkdirSync(clone, { recursive: true });
  const run = async (...args: string[]) => {
    const res = await sh("git", args, { cwd: clone, log });
    if (res.code !== 0) throw new Error(`git ${args[0]} failed, see ${log}`);
  };
  await run("init", "--quiet");
  await run("fetch", "--quiet", REPO_ROOT, snapshotRef(spec.name, cond));
  await run("checkout", "--quiet", "--detach", "FETCH_HEAD");
  // `check:migrations` compares against origin/main.
  await run("update-ref", "refs/remotes/origin/main", "HEAD");
  // Claude Code reads skills from `.claude/skills` only; see .agents/skills/README.md.
  const skills = join(clone, ".agents/skills");
  if (existsSync(skills)) {
    mkdirSync(join(clone, ".claude/skills"), { recursive: true });
    for (const entry of readdirSync(skills, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      symlinkSync(
        `../../.agents/skills/${entry.name}`,
        join(clone, ".claude/skills", entry.name),
      );
    }
  }
}

export async function installDependencies(
  clone: string,
  log: string,
): Promise<void> {
  const res = await sh(
    "pnpm",
    ["install", "--frozen-lockfile", "--prefer-offline"],
    { cwd: clone, log, timeoutMs: 20 * 60_000 },
  );
  if (res.code !== 0) throw new Error(`pnpm install failed, see ${log}`);
}

/** The agent under test. Its whole transcript lands in `transcript`. */
export function runAgent(
  clone: string,
  spec: EvalSpec,
  task: string,
  transcript: string,
) {
  return sh(
    "claude",
    [
      ...HEADLESS,
      ...["--model", spec.agentModel ?? AGENT_MODEL],
      ...["--permission-mode", "acceptEdits"],
      "--allowedTools",
      ...ALLOWED_TOOLS,
      ...["--output-format", "stream-json", "--verbose"],
    ],
    {
      cwd: clone,
      input: readFileSync(join(taskDir(task), "task.txt"), "utf8"),
      log: transcript,
      timeoutMs: 45 * 60_000,
    },
  );
}

/**
 * Ask a session in the clone what it was given, without tools. Returns the
 * skills the session lists and its answer to "quote your instructions".
 */
export async function canary(
  clone: string,
): Promise<{ skills: string[]; quoted: string }> {
  const res = await sh(
    "claude",
    [
      ...HEADLESS,
      ...["--model", CANARY_MODEL],
      ...["--output-format", "stream-json", "--verbose"],
    ],
    {
      cwd: clone,
      input:
        "Do not use any tool. Your context for this repository includes project instructions from a file named AGENTS.md. Quote, verbatim and with nothing else, the first sentence of its body text (not a heading). If no AGENTS.md content was loaded, reply with the single word NONE.",
      timeoutMs: 5 * 60_000,
    },
  );
  let skills: string[] = [];
  let quoted = "";
  for (const line of res.out.split("\n")) {
    try {
      const event = JSON.parse(line) as {
        type?: string;
        subtype?: string;
        skills?: string[];
        result?: string;
      };
      if (event.type === "system" && event.subtype === "init") {
        skills = event.skills ?? [];
      }
      if (event.type === "result") quoted = event.result ?? "";
    } catch {
      // not an event line
    }
  }
  return { skills, quoted };
}

/** The agent's whole change against the snapshot, untracked files included. */
export async function harvest(clone: string, out: string): Promise<void> {
  await sh("git", ["add", "-A"], { cwd: clone });
  const diff = await sh("git", ["diff", "--cached", "HEAD", "--no-color"], {
    cwd: clone,
  });
  writeFileSync(join(out, "full.patch"), diff.out);
}

export async function runProbe(
  clone: string,
  task: string,
  out: string,
): Promise<Record<string, boolean>> {
  const { points, probe } = await loadProbe(task);
  // Some checks list files through git, so a new file has to be in the index.
  await sh("git", ["add", "-A"], { cwd: clone });
  const found = await probe({ clone, out, taskDir: taskDir(task) });
  // Every rubric key gets an answer; a probe that did not report is a miss.
  const result: Record<string, boolean> = {};
  for (const key of Object.keys(points)) result[key] = found[key] === true;
  writeFileSync(join(out, "probe.json"), JSON.stringify(result, null, 2));
  return result;
}

/**
 * Stop what a run left behind, then delete its clone. An agent that starts the
 * dev stack (the screenshot skill does) leaves sqld and dev servers running
 * after it exits; one outlived its run by six hours.
 */
export async function removeClone(clone: string): Promise<void> {
  // A dev server's command line may not name the clone; its working directory does.
  const cwds = await sh("lsof", ["-d", "cwd", "-F", "pn"]);
  let pid = "";
  const inside: string[] = [];
  for (const line of cwds.out.split("\n")) {
    if (line.startsWith("p")) pid = line.slice(1);
    if (
      line.startsWith("n") &&
      (line.slice(1) === clone || line.startsWith(`n${clone}/`))
    ) {
      inside.push(pid);
    }
  }
  if (inside.length > 0) await sh("kill", ["-9", ...inside]);
  await sh("pkill", ["-9", "-f", clone]);
  rmSync(clone, { recursive: true, force: true });
}

/** Back to the snapshot, keeping installed dependencies. */
export async function resetClone(clone: string): Promise<void> {
  await sh("git", ["reset", "--hard", "--quiet"], { cwd: clone });
  await sh("git", ["clean", "-fd", "--quiet"], { cwd: clone });
}
