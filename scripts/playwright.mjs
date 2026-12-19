// Playwright for the scripts that drive a browser. No package depends on one:
// it is fetched once into the tools cache, as dev-stack.mjs does for sqld.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const toolsDir = join(repo, "node_modules", ".cache", "openstatus-tools");
// The workspace catalog pins the version, so a bump there reaches the cache.
const PLAYWRIGHT_VERSION = /^\s+playwright:\s*(\S+)/m.exec(
  readFileSync(join(repo, "pnpm-workspace.yaml"), "utf8"),
)?.[1];

export async function loadPlaywright() {
  if (!PLAYWRIGHT_VERSION) {
    throw new Error("pnpm-workspace.yaml has no playwright catalog entry");
  }
  const req = createRequire(join(toolsDir, "package.json"));
  const installed = join(toolsDir, "node_modules/playwright/package.json");
  const current =
    existsSync(installed) &&
    JSON.parse(readFileSync(installed, "utf8")).version === PLAYWRIGHT_VERSION;
  if (!current) {
    mkdirSync(toolsDir, { recursive: true });
    const manifest = join(toolsDir, "package.json");
    const pkg = existsSync(manifest)
      ? JSON.parse(readFileSync(manifest, "utf8"))
      : { name: "openstatus-tools", private: true, dependencies: {} };
    pkg.dependencies.playwright = PLAYWRIGHT_VERSION;
    writeFileSync(manifest, JSON.stringify(pkg, null, 2));
    console.error(`fetching playwright ${PLAYWRIGHT_VERSION} into ${toolsDir}`);
    execFileSync(
      "npm",
      ["install", "--prefix", toolsDir, "--no-audit", "--no-fund"],
      { stdio: "inherit" },
    );
  }
  const playwright = req("playwright");
  // checked on every load: a download that failed once is tried again
  if (!existsSync(playwright.chromium.executablePath())) {
    execFileSync(
      join(toolsDir, "node_modules/.bin/playwright"),
      ["install", "chromium"],
      { stdio: "inherit" },
    );
  }
  return playwright;
}
