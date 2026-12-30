#!/usr/bin/env node
// `pnpm verify:test` against a database of its own: a throwaway sqld on a free
// port, migrated and seeded, removed afterwards. Nothing on :8080 is touched,
// so it is safe next to a running dev stack or a prod dump.
//
//   node scripts/verify-test.mjs                       # affected packages
//   node scripts/verify-test.mjs --filter=@openstatus/services
//
// Arguments replace `--affected` and go to `turbo run test` as given. Packages
// whose tests use the database run one at a time; the others run beside them.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const turboArgs = process.argv.slice(2);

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

// dev-stack.mjs owns fetching the pinned sqld.
const sqld = /^sqld: (.+)$/m.exec(
  execFileSync("node", [join(repo, "scripts/dev-stack.mjs"), "tools"], {
    encoding: "utf8",
  }),
)?.[1];
if (!sqld) throw new Error("dev-stack.mjs tools printed no sqld path");

const port = await freePort();
const dir = mkdtempSync(join(tmpdir(), "openstatus-verify-"));
const url = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  DATABASE_URL: url,
  DATABASE_AUTH_TOKEN: "basic:token",
};

const server = spawn(
  sqld,
  ["--db-path", join(dir, "db"), "--http-listen-addr", `127.0.0.1:${port}`],
  { stdio: ["ignore", "ignore", "pipe"] },
);
let sqldErrors = "";
server.stderr.on("data", (chunk) => {
  sqldErrors = (sqldErrors + chunk).slice(-2000);
});

function cleanup() {
  server.kill("SIGKILL");
  rmSync(dir, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    cleanup();
    process.exit(130);
  });
}

async function ready() {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) {
      throw new Error(`sqld exited with ${server.exitCode}\n${sqldErrors}`);
    }
    try {
      if ((await fetch(`${url}/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`sqld did not answer on ${url}`);
}

// Async, so the signal handlers above can run while a step is in flight.
function run(cmd, args) {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { cwd: repo, env, stdio: "inherit" });
    child.on("error", fail);
    child.on("exit", (status) =>
      status === 0
        ? done()
        : fail(new Error(`${cmd} ${args.join(" ")} failed`)),
    );
  });
}

// Arguments up to a `--` say what to run; from the `--` on they belong to the
// test command.
const passthrough = turboArgs.includes("--")
  ? turboArgs.slice(turboArgs.indexOf("--"))
  : [];
const options =
  passthrough.length > 0 ? turboArgs.slice(0, -passthrough.length) : turboArgs;
const selectors = [];
const flags = [];
for (let i = 0; i < options.length; i++) {
  const arg = options[i];
  if (arg === "--filter" || arg === "-F") {
    selectors.push(arg, options[++i]);
  } else if (arg === "--affected" || arg.startsWith("--filter=")) {
    selectors.push(arg);
  } else {
    flags.push(arg);
  }
}

// The packages turbo would test, split by whether their tests use the database.
// Only those have to run one package at a time: they share this sqld.
function selection() {
  const plan = JSON.parse(
    execFileSync(
      "pnpm",
      [
        "turbo",
        "run",
        "test",
        "--dry=json",
        ...(selectors.length > 0 ? selectors : ["--affected"]),
      ],
      {
        cwd: repo,
        env,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "inherit"],
      },
    ),
  );
  const database = [];
  const rest = [];
  for (const task of plan.tasks) {
    const config = join(repo, task.directory, "vitest.config.ts");
    const shared =
      existsSync(config) &&
      /database:\s*true/.test(readFileSync(config, "utf8"));
    (shared ? database : rest).push(`--filter=${task.package}`);
  }
  return { database, rest };
}

function test(filters, ...limit) {
  return run("pnpm", [
    "turbo",
    "run",
    "test",
    ...limit,
    ...filters,
    ...flags,
    ...passthrough,
  ]);
}

let code = 0;
try {
  await ready();
  console.log(`verify-test: throwaway sqld on ${url}`);
  await run("pnpm", ["--filter", "@openstatus/db", "migrate"]);
  await run("pnpm", ["--filter", "@openstatus/db", "seed"]);
  const { database, rest } = selection();
  const runs = await Promise.allSettled([
    database.length > 0 && test(database, "--concurrency=1"),
    rest.length > 0 && test(rest),
  ]);
  const failed = runs.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
} catch (error) {
  console.error(`verify-test: ${error.message}`);
  code = 1;
} finally {
  cleanup();
}
process.exit(code);
