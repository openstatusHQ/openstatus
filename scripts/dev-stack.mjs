#!/usr/bin/env node
// Bring up (or tear down) what a dashboard screenshot needs: sqld,
// the env files, a seeded libSQL on :8080 and the dashboard on :3001.
// --api adds the API server (apps/server) on :3000, for the CLI and API casts;
// --fake-slack (implies --api) loads scripts/slack/fake.mjs into it, so the
// Slack app runs without Slack, Redis or a model, for scripts/record-slack.mjs;
// --fake-tinybird (implies --api) points it at the monitoring rows and the
// Redis counter scripts/record-agent.mjs serves while it records.
//
//   node scripts/dev-stack.mjs up [--reseed] [--api] [--fake-slack] [--fake-tinybird] [--warm /incidents/1 ...]
//   node scripts/dev-stack.mjs down
//   node scripts/dev-stack.mjs up --port 3101 --db-port 8181 --state-dir /tmp/x --no-reuse
//   node scripts/dev-stack.mjs status
//   node scripts/dev-stack.mjs tools      # only fetch sqld, agent-browser
//
// Servers already answering on their port are reused and left alone by `down`;
// only processes this script started are stopped. Flags, ports and fixtures:
// .agents/skills/screenshot/SKILL.md. --state-dir keeps the state, logs and
// database elsewhere (pass it to `down` too); --no-reuse fails instead of
// reusing a server already on a port, so a throwaway stack is never shared.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const toolsDir = join(repo, "node_modules", ".cache", "openstatus-tools");

// The sqld npm wrapper's postinstall is broken, so the platform tarball is
// unpacked by hand. Its binary reports the devbox-pinned sqld version.
const SQLD_NPM_VERSION = "0.24.1-pre.42";
// Capture engine of scripts/screenshot.mjs; not in devbox.json, pinned here.
const AGENT_BROWSER_VERSION = "0.39.1";

const args = process.argv.slice(2);
const command = args.shift();
const flags = { warm: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--warm") {
    while (args[i + 1] && !args[i + 1].startsWith("--"))
      flags.warm.push(args[++i]);
  } else if (a.startsWith("--")) {
    const next = args[i + 1];
    flags[a.slice(2)] =
      next === undefined || next.startsWith("--") ? true : args[++i];
  }
}
if (!["up", "down", "status", "tools"].includes(command)) {
  console.error(
    "usage: dev-stack.mjs up [--reseed] [--api] [--fake-slack] [--fake-tinybird] [--warm <path> ...] [--port 3001] [--db-port 8080] [--state-dir dir] [--no-reuse] | down [--state-dir dir] | status | tools",
  );
  process.exit(2);
}
if (flags["state-dir"] === true) {
  console.error("dev-stack: --state-dir needs a value");
  process.exit(2);
}

const stackDir = flags["state-dir"]
  ? resolve(flags["state-dir"])
  : join(repo, ".screenshots", "stack");
const stateFile = join(stackDir, "state.json");
const noReuse = Boolean(flags["no-reuse"]);

const port = Number(flags.port ?? 3001);
const dbPort = Number(flags["db-port"] ?? 8080);
const base = `http://localhost:${port}`;
const dbUrl = `http://127.0.0.1:${dbPort}`;
// apps/server/src/serve.ts listens on a fixed port.
const apiUrl = "http://localhost:3000";

const log = (msg) => console.error(`dev-stack: ${msg}`);
const since = (t) => `${((Date.now() - t) / 1000).toFixed(1)}s`;

function pinnedVersion(name) {
  const devbox = JSON.parse(readFileSync(join(repo, "devbox.json"), "utf8"));
  const entry = devbox.packages.find((p) => p.startsWith(`${name}@`));
  if (!entry) throw new Error(`${name} is not pinned in devbox.json`);
  return entry.slice(name.length + 1);
}

function onPath(bin) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [bin], {
    encoding: "utf8",
  });
  return r.status === 0 ? r.stdout.trim().split("\n")[0] : null;
}

// The cache has one package.json for every npm-installed tool, so a later
// install never prunes an earlier one.
function ensureNpmTool(name, version) {
  const found = onPath(name);
  if (found) return found;
  const bin = join(toolsDir, "node_modules", ".bin", name);
  if (existsSync(bin)) return bin;
  mkdirSync(toolsDir, { recursive: true });
  const manifest = join(toolsDir, "package.json");
  const pkg = existsSync(manifest)
    ? JSON.parse(readFileSync(manifest, "utf8"))
    : { name: "openstatus-tools", private: true, dependencies: {} };
  pkg.dependencies[name] = version;
  writeFileSync(manifest, JSON.stringify(pkg, null, 2));
  log(`fetching ${name} ${version} from npm into ${toolsDir}`);
  execFileSync(
    "npm",
    ["install", "--prefix", toolsDir, "--no-audit", "--no-fund"],
    { stdio: "inherit" },
  );
  return bin;
}

const ensureAgentBrowser = () =>
  ensureNpmTool("agent-browser", AGENT_BROWSER_VERSION);

function ensureSqld() {
  const found = onPath("sqld");
  if (found) return found;
  const bin = join(toolsDir, "sqld", "sqld");
  if (existsSync(bin)) return bin;
  const os = { linux: "linux", darwin: "darwin" }[process.platform];
  const arch = { x64: "x64", arm64: "arm64" }[process.arch];
  if (!os || !arch)
    throw new Error(
      `no sqld npm build for ${process.platform}-${process.arch}; install sqld ${pinnedVersion("sqld")} yourself`,
    );
  log(
    `fetching sqld ${pinnedVersion("sqld")} (npm @sqld/${os}-${arch}@${SQLD_NPM_VERSION})`,
  );
  const tmp = mkdtempSync(join(tmpdir(), "sqld-"));
  const tarball = execFileSync(
    "npm",
    [
      "pack",
      `@sqld/${os}-${arch}@${SQLD_NPM_VERSION}`,
      "--pack-destination",
      tmp,
      "--silent",
    ],
    { encoding: "utf8" },
  ).trim();
  execFileSync("tar", ["xzf", join(tmp, tarball), "-C", tmp, "package/sqld"]);
  mkdirSync(dirname(bin), { recursive: true });
  renameSync(join(tmp, "package", "sqld"), bin);
  rmSync(tmp, { recursive: true, force: true });
  return bin;
}

function ensureEnvFiles() {
  for (const dir of ["apps/dashboard", "apps/server", "packages/db"]) {
    const target = join(repo, dir, ".env");
    if (!existsSync(target)) {
      copyFileSync(join(repo, dir, ".env.example"), target);
      log(`created ${dir}/.env from .env.example`);
    }
  }
}

async function sql(statements) {
  const res = await fetch(dbUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ statements }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const body = await res.json();
  return body.map((r) => {
    if (r.error) throw new Error(r.error.message);
    return r.results.rows;
  });
}

async function dashboardUp() {
  const res = await fetch(`${base}/login`, {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  return res?.status === 200;
}

// /ping answers 200 while the database is up, even with Unkey or Redis
// missing; anything else on :3000 is not this API.
async function apiUp() {
  const res = await fetch(`${apiUrl}/ping`, {
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  return res?.status === 200;
}

async function waitFor(check, what, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} did not come up within ${ms / 1000}s`);
}

function readState() {
  return existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, "utf8"))
    : {};
}

function writeState(state) {
  mkdirSync(stackDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

// Detached with its own process group, so `down` can stop pnpm, next and its
// workers together via the negative pid.
function launch(name, cmd, cmdArgs, opts) {
  const out = openSync(join(stackDir, `${name}.log`), "a");
  const child = spawn(cmd, cmdArgs, {
    ...opts,
    detached: true,
    stdio: ["ignore", out, out],
  });
  child.unref();
  log(
    `started ${name} (pid ${child.pid}, log ${join(stackDir, `${name}.log`)})`,
  );
  return child.pid;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// The recorded pid leads a process group. The launcher (pnpm) can exit before
// next does, and after a reboot the pid can belong to something else, so the
// group's members decide, not the leader.
function groupMembers(pgid) {
  // Full command lines, so a group can be told apart by what it runs. Not
  // `pgrep -a`: on macOS it prints no command line.
  // Separate -o options: procps reads "pgid=,args=" as one column titled ",args=".
  const r = spawnSync("ps", ["-A", "-ww", "-o", "pgid=", "-o", "args="], {
    encoding: "utf8",
  });
  // Guessing "empty" would make `down` drop the state while the stack runs.
  if (r.error || r.status !== 0)
    throw new Error(
      `ps is needed to stop the stack: ${r.error?.message ?? r.stderr.trim()}`,
    );
  return r.stdout
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
    .filter((m) => m?.[1] === String(pgid))
    .map((m) => m[2]);
}

// Signal 0 probes the group without ps, which `up` must not depend on.
function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

const SQLD_GROUP = /\bsqld\b/;
const DASHBOARD_GROUP = /\b(pnpm|node|next-server)\b/;
// Any Node app can reuse a stale pid; only the API server runs src/serve.ts.
const API_GROUP = /\bsrc\/serve\.ts\b/;
const ours = (pid, expected) =>
  Boolean(pid) && groupMembers(pid).some((m) => expected.test(m));

function stop(name, pid, expected) {
  if (!pid) return;
  const members = groupMembers(pid);
  if (members.length === 0) return;
  if (!members.some((m) => expected.test(m))) {
    log(`not stopping ${name}: pid ${pid} now belongs to "${members[0]}"`);
    return;
  }
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    try {
      process.kill(-pid, signal);
    } catch {
      return;
    }
    const until = Date.now() + 5000;
    while (groupMembers(pid).length && Date.now() < until)
      spawnSync("sleep", ["0.2"]);
    if (groupMembers(pid).length === 0) break;
  }
  log(`stopped ${name} (pid ${pid})`);
}

async function up() {
  const started = Date.now();
  mkdirSync(stackDir, { recursive: true });
  const sqld = ensureSqld();
  ensureAgentBrowser();
  ensureEnvFiles();
  const toolPath = [dirname(sqld), process.env.PATH].join(delimiter);
  const state = readState();

  // The seed wipes every table, so only a database this run created is seeded
  // without being asked; a reused server may hold someone's real data.
  let fresh = false;
  if (await sql(["select 1"])) {
    if (noReuse)
      throw new Error(`something already answers at ${dbUrl}; not reusing it`);
    log(`reusing sqld at ${dbUrl}`);
    if (!ours(state.sqld, SQLD_GROUP)) delete state.sqld;
  } else {
    const dbPath = join(stackDir, "openstatus-dev.db");
    fresh = !existsSync(dbPath);
    state.sqld = launch("sqld", sqld, [
      "--db-path",
      dbPath,
      "--http-listen-addr",
      `127.0.0.1:${dbPort}`,
    ]);
    writeState(state);
    // A taken port ends our sqld; without this, migrate and seed would run
    // against whatever server holds the port.
    await waitFor(
      async () => {
        if (!groupAlive(state.sqld))
          throw new Error(`sqld exited; see ${join(stackDir, "sqld.log")}`);
        return sql(["select 1"]);
      },
      "sqld",
      20000,
    );
    log(`sqld answering after ${since(started)}`);
  }

  const env = {
    ...process.env,
    PATH: toolPath,
    DATABASE_URL: dbUrl,
    DATABASE_AUTH_TOKEN: process.env.DATABASE_AUTH_TOKEN ?? "any-token",
  };
  const run = (script) => {
    const t = Date.now();
    const r = spawnSync("pnpm", ["--filter", "@openstatus/db", script], {
      cwd: repo,
      env,
      stdio: "inherit",
    });
    if (r.status !== 0)
      throw new Error(`pnpm --filter @openstatus/db ${script} failed`);
    log(`${script}: ${since(t)}`);
  };
  run("migrate");
  const [sessions] = (await sql([
    "select count(*) from session where session_token = 'seed-session-max'",
  ])) ?? [[[0]]];
  const seeded = sessions[0][0] > 0;
  if (flags.reseed || (fresh && !seeded)) run("seed");
  else if (!seeded)
    log(
      `no seeded session in the existing database at ${dbUrl}; pass --reseed to wipe and seed it`,
    );
  else
    log("seed present (seed-session-max); pass --reseed to reset the fixtures");

  if (await dashboardUp()) {
    if (noReuse)
      throw new Error(`something already answers at ${base}; not reusing it`);
    log(`reusing dashboard at ${base}`);
    if (!ours(state.dashboard, DASHBOARD_GROUP)) delete state.dashboard;
  } else {
    state.dashboard = launch(
      "dashboard",
      "pnpm",
      ["--filter", "@openstatus/dashboard", "dev"],
      { cwd: repo, env: { ...env, PORT: String(port) } },
    );
    writeState(state);
    const t = Date.now();
    // Next refuses a second dev server per app dir; fail now, not after 180s.
    await waitFor(
      async () => {
        if (!groupAlive(state.dashboard))
          throw new Error(
            `dashboard exited; see ${join(stackDir, "dashboard.log")}`,
          );
        return dashboardUp();
      },
      "dashboard",
      180000,
    );
    log(`dashboard answering after ${since(t)}`);
  }

  const withApi = flags.api || flags["fake-slack"] || flags["fake-tinybird"];
  if (withApi) {
    const fakeSlack = Boolean(flags["fake-slack"]);
    if (await apiUp()) {
      log(
        `reusing API at ${apiUrl}${fakeSlack ? " (if it was started without --fake-slack, run down first)" : ""}`,
      );
      if (!ours(state.api, API_GROUP)) delete state.api;
    } else {
      // Development mode: an API key stands in for its workspace id (key "1"
      // is the seeded workspace) and Unkey is never called. Tinybird is off.
      // .env fills the rest; variables set here win over it.
      state.api = launch(
        "api",
        "node",
        [
          "--env-file=.env",
          ...(fakeSlack
            ? ["--import", join(repo, "scripts/slack/fake.mjs")]
            : []),
          "--import",
          "@oxc-node/core/register",
          "src/serve.ts",
        ],
        {
          cwd: join(repo, "apps/server"),
          // These win over the inherited environment: a NODE_ENV=production
          // shell would make the API reject the development key.
          env: {
            ...env,
            NODE_ENV: "development",
            TINYBIRD_NOOP: flags["fake-tinybird"] ? "false" : "true",
            ...(flags["fake-tinybird"] && {
              TINYBIRD_URL: "http://127.0.0.1:3098",
              TINY_BIRD_API_KEY: "fake",
              // The MCP create budget counts in Redis; the recorder answers it.
              UPSTASH_REDIS_REST_URL: "http://127.0.0.1:3098/redis",
              UPSTASH_REDIS_REST_TOKEN: "fake",
            }),
            FLY_REGION: "ams",
            // Validated at import by @openstatus/emails; nothing here mails.
            RESEND_API_KEY: "re_local",
            // The fake answers Redis and the model; these only have to be set.
            ...(fakeSlack && {
              SLACK_SIGNING_SECRET: "local-slack-signing-secret",
              AI_GATEWAY_API_KEY: "fake",
              UPSTASH_REDIS_REST_URL: "https://redis.fake.local",
              UPSTASH_REDIS_REST_TOKEN: "fake",
              // Only how the app's links read in the recorded messages.
              DASHBOARD_URL: "https://app.openstatus.dev",
            }),
          },
        },
      );
      writeState(state);
      const t = Date.now();
      await waitFor(apiUp, "API", 60000);
      log(`API answering after ${since(t)}`);
    }
  }

  // The first request to a route pays the Turbopack compile (10s+); do it here
  // so the screenshot's navigation never races a timeout.
  for (const path of flags.warm) {
    const t = Date.now();
    const res = await fetch(base + path, {
      headers: {
        cookie:
          "authjs.session-token=seed-session-max; workspace-slug=love-openstatus",
      },
      redirect: "manual",
    }).catch(() => null);
    log(`warmed ${path}: ${res?.status ?? "unreachable"} in ${since(t)}`);
  }
  writeState(state);
  log(
    `ready in ${since(started)}: dashboard ${base}, sqld ${dbUrl}${withApi ? `, API ${apiUrl}` : ""}`,
  );
}

async function down() {
  const state = readState();
  stop("api", state.api, API_GROUP);
  stop("dashboard", state.dashboard, DASHBOARD_GROUP);
  stop("sqld", state.sqld, SQLD_GROUP);
  if (!state.api && !state.dashboard && !state.sqld)
    log("nothing started by this script is running");
  rmSync(stateFile, { force: true });
}

async function status() {
  const state = readState();
  console.log(
    `dashboard ${base}: ${(await dashboardUp()) ? "up" : "down"}${state.dashboard ? ` (pid ${state.dashboard}${alive(state.dashboard) ? "" : ", gone"})` : ""}`,
  );
  console.log(
    `sqld ${dbUrl}: ${(await sql(["select 1"])) ? "up" : "down"}${state.sqld ? ` (pid ${state.sqld}${alive(state.sqld) ? "" : ", gone"})` : ""}`,
  );
  console.log(
    `API ${apiUrl}: ${(await apiUp()) ? "up" : "down"}${state.api ? ` (pid ${state.api}${alive(state.api) ? "" : ", gone"})` : ""}`,
  );
}

function tools() {
  console.log(`sqld: ${ensureSqld()}`);
  console.log(`agent-browser: ${ensureAgentBrowser()}`);
}

try {
  await { up, down, status, tools }[command]();
} catch (e) {
  console.error(`dev-stack: ${e.message}`);
  process.exit(1);
}
