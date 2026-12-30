/**
 * Shared pieces of the agent-eval harness: paths, the eval spec, a process
 * runner, and the helpers a task's probe uses.
 *
 * Runs on node's native type stripping, so it needs no build step.
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statfsSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HARNESS = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HARNESS, "../..");

/** Results and clones live outside the repo: a run must not be able to read them. */
export const HOME =
  process.env.AGENT_EVAL_HOME ??
  join(homedir(), ".cache/openstatus-agent-eval");

export const AGENT_MODEL = "claude-fable-5-2";
export const JUDGE_MODEL = "claude-opus-5-5";
export const CANARY_MODEL = "claude-haiku-5-5";

/** A clone with dependencies installed is several GB; four at once filled a disk. */
export const MAX_CONCURRENCY = 2;
export const FREE_GB_PER_RUN = 8;

export type Condition = {
  /** Paths deleted from the snapshot. */
  remove?: string[];
  /** Per file, a regular expression; matching lines are deleted. */
  dropLines?: Record<string, string>;
};

export type EvalSpec = {
  name: string;
  /** What the eval decides, in one sentence. */
  question: string;
  conditions: Record<string, Condition>;
  tasks: string[];
  replicates: number;
  /** The text under test stays only if treatment leads control by `minLead`. */
  rule: { treatment: string; control: string; minLead: number };
  agentModel?: string;
  judgeModel?: string;
};

export type Assignment = { id: string; task: string; cond: string };

export type Plan = {
  hash: string;
  base: string;
  snapshots: Record<string, string>;
  assignments: Assignment[];
};

export type ProbeContext = {
  /** The clone holding the change under test. */
  clone: string;
  /** Where the probe may write logs. */
  out: string;
  /** The task's own folder in the harness. */
  taskDir: string;
};

export type ProbeModule = {
  /** Points per probe key. A key missing from the result scores nothing. */
  points: Record<string, number>;
  probe: (ctx: ProbeContext) => Promise<Record<string, boolean>>;
};

export function specPath(name: string): string {
  return join(HARNESS, "evals", `${name}.json`);
}

export function readSpec(name: string): EvalSpec {
  const path = specPath(name);
  if (!existsSync(path)) throw new Error(`no eval at ${path}`);
  const spec = JSON.parse(readFileSync(path, "utf8")) as EvalSpec;
  if (spec.name !== name) {
    throw new Error(`${path}: "name" must be "${name}"`);
  }
  if ("base" in spec.conditions) {
    throw new Error(`${path}: "base" is reserved for the untouched snapshot`);
  }
  for (const key of [spec.rule.treatment, spec.rule.control]) {
    if (!spec.conditions[key]) {
      throw new Error(`${path}: rule names an unknown condition "${key}"`);
    }
  }
  for (const task of spec.tasks) {
    if (!existsSync(join(taskDir(task), "task.txt"))) {
      throw new Error(`${path}: unknown task "${task}"`);
    }
  }
  return spec;
}

export const taskDir = (task: string) => join(HARNESS, "tasks", task);
export const evalDir = (name: string) => join(HOME, name);
export const cloneDir = (name: string, id: string) =>
  join(HOME, "clones", `${name}-${id}`);

export function readJson<T>(path: string): T | null {
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as T)
    : null;
}

export async function loadProbe(task: string): Promise<ProbeModule> {
  return (await import(join(taskDir(task), "probe.mts"))) as ProbeModule;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? filesUnder(join(dir, entry.name))
        : [join(dir, entry.name)],
    )
    .sort();
}

/**
 * The pre-registration: the spec, and every task's prompt, rubric, probes and
 * references. A change to any of them after the plan was drawn is a change to
 * the instrument, and the scorecard says so.
 */
export function specHash(spec: EvalSpec): string {
  const hash = createHash("sha256");
  const files = [
    specPath(spec.name),
    ...spec.tasks.flatMap((task) => filesUnder(taskDir(task))),
  ];
  for (const file of files) {
    hash.update(file.slice(HARNESS.length));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

export function git(
  args: string[],
  options: { cwd?: string; env?: Record<string, string>; input?: string } = {},
): string {
  return execFileSync("git", args, {
    cwd: options.cwd ?? REPO_ROOT,
    env: { ...process.env, ...options.env },
    input: options.input,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export function freeGb(path: string): number {
  const { bavail, bsize } = statfsSync(path);
  return (bavail * bsize) / 1024 ** 3;
}

export type ShResult = { code: number | null; timedOut: boolean; out: string };

/** Run a command. Output goes to `log` when given, otherwise it is returned. */
export function sh(
  cmd: string,
  args: string[],
  options: {
    cwd?: string;
    env?: Record<string, string>;
    log?: string;
    input?: string;
    timeoutMs?: number;
  } = {},
): Promise<ShResult> {
  return new Promise((done) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      // Its own process group, so a timeout takes the whole tree with it.
      detached: true,
    });
    const file = options.log
      ? createWriteStream(options.log, { flags: "a" })
      : null;
    let out = "";
    const take = (chunk: Buffer) => {
      if (file) file.write(chunk);
      else out += chunk;
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    if (options.input !== undefined) child.stdin?.end(options.input);
    let timedOut = false;
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            if (child.pid) process.kill(-child.pid, "SIGKILL");
          } catch {
            // already gone
          }
        }, options.timeoutMs)
      : null;
    child.on("error", () => done({ code: 127, timedOut, out }));
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      file?.end();
      done({ code, timedOut, out });
    });
  });
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => done(port));
    });
  });
}

/**
 * A migrated and seeded throwaway database for a probe, the way
 * `scripts/verify-test.mjs` makes one. `fn` receives the environment to run
 * tests with.
 */
export async function withDatabase<T>(
  ctx: ProbeContext,
  fn: (env: Record<string, string>) => Promise<T>,
): Promise<T> {
  const log = join(ctx.out, "probe-detail.log");
  const tools = await sh("node", ["scripts/dev-stack.mjs", "tools"], {
    cwd: ctx.clone,
  });
  const sqld = /^sqld: (.+)$/m.exec(tools.out)?.[1];
  if (!sqld) throw new Error("dev-stack.mjs tools printed no sqld path");
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), "openstatus-agent-eval-"));
  const db = {
    DATABASE_URL: `http://127.0.0.1:${port}`,
    DATABASE_AUTH_TOKEN: "basic:token",
  };
  const server = spawn(
    sqld,
    ["--db-path", join(dir, "db"), "--http-listen-addr", `127.0.0.1:${port}`],
    { stdio: "ignore" },
  );
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        if ((await fetch(`${db.DATABASE_URL}/health`)).ok) break;
      } catch {
        // not listening yet
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    for (const script of ["migrate", "seed"]) {
      const res = await sh("pnpm", ["--filter", "@openstatus/db", script], {
        cwd: ctx.clone,
        env: db,
        log,
      });
      if (res.code !== 0)
        throw new Error(`database ${script} failed, see ${log}`);
    }
    return await fn({ ...db, NODE_ENV: "test", RESEND_API_KEY: "test-key" });
  } finally {
    server.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Copy one of the task's hidden test files into the clone, run it, and return
 * pass or fail per test, keyed by the first word of the test's title. The file
 * is removed again; a test that could not load scores nothing.
 */
export async function hiddenTest(
  ctx: ProbeContext,
  options: {
    /** File name under the task's `probes/`. */
    file: string;
    /** Package folder in the clone, such as `packages/services`. */
    pkg: string;
    /** Where the file goes, relative to the package. */
    dest: string;
    env?: Record<string, string>;
  },
): Promise<Record<string, boolean>> {
  const target = join(ctx.clone, options.pkg, options.dest);
  const report = join(ctx.out, `${options.file}.json`);
  rmSync(report, { force: true });
  copyFileSync(join(ctx.taskDir, "probes", options.file), target);
  try {
    await sh(
      "pnpm",
      [
        "exec",
        "vitest",
        "run",
        options.dest,
        "--reporter=json",
        `--outputFile=${report}`,
      ],
      {
        cwd: join(ctx.clone, options.pkg),
        env: options.env,
        log: join(ctx.out, "probe-detail.log"),
        timeoutMs: 10 * 60_000,
      },
    );
  } finally {
    rmSync(target, { force: true });
  }
  const result: Record<string, boolean> = {};
  type Report = {
    testResults?: { assertionResults?: { title: string; status: string }[] }[];
  };
  for (const file of readJson<Report>(report)?.testResults ?? []) {
    for (const test of file.assertionResults ?? []) {
      result[test.title.split(" ")[0]] = test.status === "passed";
    }
  }
  return result;
}

/** `pnpm verify` in the clone: the repo's own checks, the ratchet included. */
export async function verifyPasses(ctx: ProbeContext): Promise<boolean> {
  const res = await sh("pnpm", ["verify"], {
    cwd: ctx.clone,
    log: join(ctx.out, "verify.log"),
    timeoutMs: 15 * 60_000,
  });
  return res.code === 0;
}

export function median(values: (number | null | undefined)[]): number | null {
  const sorted = values
    .filter((v): v is number => typeof v === "number")
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = sorted.length / 2;
  return sorted.length % 2
    ? sorted[Math.floor(mid)]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}
