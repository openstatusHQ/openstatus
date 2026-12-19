// Playwright for the scripts that drive a browser. No package depends on one:
// it is fetched once into the tools cache, as dev-stack.mjs does for sqld.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const toolsDir = join(repo, "node_modules", ".cache", "openstatus-tools");
// The workspace catalog's version.
const PLAYWRIGHT_VERSION = "1.65.1";

export async function loadPlaywright() {
  const req = createRequire(join(toolsDir, "package.json"));
  try {
    return req("playwright");
  } catch {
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
    execFileSync(
      join(toolsDir, "node_modules/.bin/playwright"),
      ["install", "chromium"],
      { stdio: "inherit" },
    );
    return req("playwright");
  }
}
