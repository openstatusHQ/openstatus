/**
 * Fails when a toolchain pin floats. `devbox.json` pins an exact version of
 * every tool, and each CI workflow pins the same node: `tsc` and test results
 * differ by version, so a drifting pin makes `pnpm verify` disagree with CI
 * for reasons unrelated to the change.
 *
 * Runs on node's native type stripping, so it needs no build step.
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS = join(REPO_ROOT, ".github/workflows");
const EXACT = /^\d+\.\d+\.\d+$/;

const errors: string[] = [];

const { packages } = JSON.parse(
  readFileSync(join(REPO_ROOT, "devbox.json"), "utf8"),
) as { packages: string[] };

const pinned = new Map<string, string>();
for (const entry of packages) {
  const at = entry.lastIndexOf("@");
  const [name, version] =
    at > 0 ? [entry.slice(0, at), entry.slice(at + 1)] : [entry, ""];
  pinned.set(name, version);
  if (!EXACT.test(version)) {
    errors.push(
      `devbox.json: "${entry}" is not an exact version. Pin it as ${name}@x.y.z.`,
    );
  }
}

const node = pinned.get("nodejs");
if (!node) errors.push('devbox.json: no "nodejs@x.y.z" entry.');

const NODE_VERSION = /^\s*node-version:\s*["']?([^"'\s#]+)/;
for (const file of readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f))) {
  readFileSync(join(WORKFLOWS, file), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const version = NODE_VERSION.exec(line)?.[1];
      if (version && node && version !== node) {
        errors.push(
          `.github/workflows/${file}:${i + 1}: node-version is ${version}, devbox.json pins ${node}. Use the same exact version in both.`,
        );
      }
    });
}

if (errors.length > 0) {
  console.error("Toolchain pins drifted:");
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}
console.log(
  `Toolchain pins are exact (${[...pinned].map(([n, v]) => `${n} ${v}`).join(", ")}).`,
);
