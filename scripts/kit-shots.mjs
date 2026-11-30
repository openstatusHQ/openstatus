#!/usr/bin/env node
// Shoot every kit fixture of the dashboard (`apps/dashboard/src/fixtures`,
// served at /kit/<name> in development). Other flags go to screenshot.mjs.
//
//   node scripts/kit-shots.mjs --label before
//   node scripts/kit-shots.mjs --label after --theme both
//   node scripts/screenshot-diff.mjs .screenshots/<branch>/before .screenshots/<branch>/after

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const paths = readdirSync(join(repo, "apps/dashboard/src/fixtures"))
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => `/kit/${file.slice(0, -".tsx".length)}`)
  .sort();

const result = spawnSync(
  process.execPath,
  [
    join(repo, "scripts/screenshot.mjs"),
    "--app",
    "dashboard",
    "--selector",
    "[data-fixture]",
    ...process.argv.slice(2),
    ...paths,
  ],
  { cwd: repo, stdio: "inherit" },
);
process.exit(result.status ?? 1);
