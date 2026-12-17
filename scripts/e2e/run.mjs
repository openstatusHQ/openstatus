#!/usr/bin/env node
// `pnpm verify:e2e`: the end-to-end flows, headless and in assert mode, on a
// stack of their own. sqld and the dashboard get free ports, a throwaway
// database and a temporary state folder; nothing on :8080 or :3001 is used.
//
//   node scripts/e2e/run.mjs                    # every flow, one at a time
//   node scripts/e2e/run.mjs --flow create-status-page
//   node scripts/e2e/run.mjs --repeat 20        # rounds on one stack
//
// A flow is a tutorial in scripts/tutorials that needs no checker, or
// scripts/e2e/flows/<name>.flow.mjs. A failure leaves its evidence in .e2e/<flow>/.
// See docs/E2E.md.

import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

import { validateMeta } from "../tutorials/lib/meta.mjs";
import {
  assertMode,
  createContext,
  createSql,
  loadPlaywright,
  newContext,
} from "./driver/index.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const devStack = join(repo, "scripts", "dev-stack.mjs");
const evidenceRoot = join(repo, ".e2e");

const args = process.argv.slice(2);
const flags = {};
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith("--") || args[i + 1] === undefined) {
    console.error(
      "usage: scripts/e2e/run.mjs [--flow <name>] [--repeat <n>] (see docs/E2E.md)",
    );
    process.exit(2);
  }
  flags[args[i].slice(2)] = args[++i];
}
const repeat = Number(flags.repeat ?? 1);
if (!Number.isInteger(repeat) || repeat < 1) {
  console.error(`--repeat must be a positive integer, got ${flags.repeat}`);
  process.exit(2);
}

async function loadFlows() {
  const flows = [];
  const tutorials = join(repo, "scripts", "tutorials");
  for (const file of readdirSync(tutorials).filter((f) => f.endsWith(".mjs"))) {
    const name = file.slice(0, -4);
    const mod = await import(pathToFileURL(join(tutorials, file)).href);
    const problems = validateMeta(mod.meta, name);
    if (problems.length) throw new Error(problems.join("\n"));
    flows.push({ name, mod, order: mod.meta.order });
  }
  const own = join(repo, "scripts", "e2e", "flows");
  for (const file of existsSync(own) ? readdirSync(own) : []) {
    if (!file.endsWith(".flow.mjs")) continue;
    const mod = await import(pathToFileURL(join(own, file)).href);
    flows.push({
      name: file.slice(0, -9),
      mod,
      order: Number.MAX_SAFE_INTEGER,
    });
  }
  return flows.sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name),
  );
}

const all = await loadFlows();
// The stack is sqld and the dashboard; a flow that requires more is left out.
const runnable = all.filter((f) => !f.mod.meta?.requires?.length);
const selected = flags.flow
  ? all.filter((f) => f.name === flags.flow)
  : runnable;
if (flags.flow && !runnable.some((f) => f.name === flags.flow)) {
  console.error(
    selected.length
      ? `${flags.flow} needs ${selected[0].mod.meta.requires.join(", ")}, which this stack does not run`
      : `no flow ${flags.flow}; flows: ${runnable.map((f) => f.name).join(", ")}`,
  );
  process.exit(2);
}

function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

const dbPort = await freePort();
let port = await freePort();
while (port === dbPort) port = await freePort();
rmSync(join(evidenceRoot, "dashboard.log"), { force: true });
const stateDir = mkdtempSync(join(tmpdir(), "openstatus-e2e-"));
const base = `http://localhost:${port}`;
const db = `http://127.0.0.1:${dbPort}`;
const stackArgs = ["--state-dir", stateDir];

let upChild = null;
let browser = null;
let tornDown = false;
let keepLog = false;
// Synchronous, so a signal handler can finish it before the process exits.
// False when `down` failed: the state folder then holds what is still running.
function teardown() {
  if (tornDown) return true;
  tornDown = true;
  upChild?.kill("SIGTERM");
  const down = spawnSync(process.execPath, [devStack, "down", ...stackArgs], {
    stdio: "inherit",
  });
  const dashboardLog = join(stateDir, "dashboard.log");
  if (keepLog && existsSync(dashboardLog)) {
    mkdirSync(evidenceRoot, { recursive: true });
    copyFileSync(dashboardLog, join(evidenceRoot, "dashboard.log"));
    console.error(`dashboard log: ${join(evidenceRoot, "dashboard.log")}`);
  }
  if (down.status !== 0) {
    console.error(
      `verify-e2e: stopping the stack failed; pids and logs are in ${stateDir}`,
    );
    return false;
  }
  rmSync(stateDir, { recursive: true, force: true });
  return true;
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    console.error(`verify-e2e: ${signal}, stopping the stack`);
    process.exit(teardown() ? 130 : 1);
  });

function up() {
  return new Promise((done, fail) => {
    upChild = spawn(
      process.execPath,
      [
        devStack,
        "up",
        "--port",
        String(port),
        "--db-port",
        String(dbPort),
        "--no-reuse",
        ...stackArgs,
      ],
      { stdio: "inherit" },
    );
    upChild.on("error", fail);
    upChild.on("exit", (code) => {
      upChild = null;
      code === 0 ? done() : fail(new Error("dev-stack.mjs up failed"));
    });
  });
}

async function runFlow({ name, mod }, round) {
  const dir = join(evidenceRoot, repeat > 1 ? `${name}.${round}` : name);
  rmSync(dir, { recursive: true, force: true });
  const context = await newContext(browser, {
    base,
    viewport: mod.meta?.viewport ?? { width: 1440, height: 900 },
  });
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await context.newPage();
  const log = [];
  page.on("console", (m) => log.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => log.push(`[pageerror] ${e.stack ?? e}`));
  page.on("requestfailed", (r) =>
    log.push(`[failed] ${r.method()} ${r.url()} ${r.failure()?.errorText}`),
  );
  page.on("response", (r) => {
    if (r.status() >= 400)
      log.push(`[${r.status()}] ${r.request().method()} ${r.url()}`);
  });
  let lastStep = null;
  const ctx = createContext({
    page,
    context,
    sql: createSql(db),
    // Seeded icons point at production sites, which block repeated headless
    // runs; Chromium routes no /favicon.ico request, so it cannot be stubbed.
    localImagesOnly: true,
    mode: assertMode((label) => {
      lastStep = label;
    }),
  });
  const started = Date.now();
  try {
    await mod.default(ctx);
    await ctx.settle();
    await context.tracing.stop();
    return { ok: true, ms: Date.now() - started };
  } catch (error) {
    const ms = Date.now() - started;
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "error.txt"),
      `step: ${lastStep ?? "(before the first step)"}\n\n${stripVTControlCharacters(error.stack ?? String(error))}\n`,
    );
    writeFileSync(join(dir, "console.log"), `${log.join("\n")}\n`);
    await page
      .screenshot({ path: join(dir, "screenshot.png"), fullPage: true })
      .catch(() => {});
    await context.tracing.stop({ path: join(dir, "trace.zip") });
    return { ok: false, ms, error, lastStep, dir };
  } finally {
    await context.close();
  }
}

let code = 0;
try {
  await up();
  const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
  if (!state.sqld || !state.dashboard)
    throw new Error("dev-stack.mjs did not start its own sqld and dashboard");
  console.log(`verify-e2e: dashboard ${base}, sqld ${db}`);

  const { chromium } = loadPlaywright();
  browser = await chromium.launch({
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  const results = [];
  for (let round = 1; round <= repeat; round++)
    for (const flow of selected) {
      const result = await runFlow(flow, round);
      results.push({ name: flow.name, round, ...result });
      const secs = (result.ms / 1000).toFixed(1).padStart(5);
      const label = repeat > 1 ? `${round}/${repeat} ${flow.name}` : flow.name;
      console.log(`${result.ok ? "pass" : "FAIL"} ${secs}s  ${label}`);
      if (!result.ok) {
        console.log(`       step: ${result.lastStep ?? "(none)"}`);
        console.log(`       ${result.error.message.split("\n")[0]}`);
        console.log(`       evidence: ${result.dir}`);
      }
    }
  const failed = results.filter((r) => !r.ok);
  console.log(
    `verify-e2e: ${results.length - failed.length} passed, ${failed.length} failed`,
  );
  if (failed.length) {
    code = 1;
    keepLog = true;
  }
} catch (error) {
  console.error(`verify-e2e: ${error.message}`);
  code = 1;
  keepLog = true;
} finally {
  await browser
    ?.close()
    .catch((e) =>
      console.error(`verify-e2e: closing the browser: ${e.message}`),
    );
  if (!teardown()) code = 1;
}
process.exit(code);
