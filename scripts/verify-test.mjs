#!/usr/bin/env node
// `pnpm verify:test` against a database of its own: a throwaway sqld on a free
// port, migrated and seeded, removed afterwards. Nothing on :8080 is touched,
// so it is safe next to a running dev stack or a prod dump.
//
//   node scripts/verify-test.mjs                       # affected packages
//   node scripts/verify-test.mjs --filter=@openstatus/services
//
// Arguments replace `--affected` and go to `turbo run test` as given.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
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
  { stdio: "ignore" },
);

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
    try {
      if ((await fetch(`${url}/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`sqld did not answer on ${url}`);
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: repo, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`);
}

let code = 0;
try {
  await ready();
  console.log(`verify-test: throwaway sqld on ${url}`);
  run("pnpm", ["--filter", "@openstatus/db", "migrate"]);
  run("pnpm", ["--filter", "@openstatus/db", "seed"]);
  run("pnpm", [
    "turbo",
    "run",
    "test",
    "--concurrency=1",
    ...(turboArgs.length > 0 ? turboArgs : ["--affected"]),
  ]);
} catch (error) {
  console.error(`verify-test: ${error.message}`);
  code = 1;
} finally {
  cleanup();
}
process.exit(code);
