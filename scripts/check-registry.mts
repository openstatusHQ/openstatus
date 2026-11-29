/**
 * Fails when `packages/ui/registry.json` drifts from the blocks it publishes.
 * A block that is not registered, or that imports something its item does not
 * declare, works in this repo and breaks for whoever installs it.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UI = "packages/ui";
const BLOCKS = "src/components/blocks";
const INTERNAL = "@openstatus/ui/";
// Present in every shadcn install, so never declared.
const IMPLICIT = ["react", "react-dom", `${INTERNAL}lib/utils`];

// A type-only import that would make the two items depend on each other.
// Fix by moving `StatusBlocksLabels` into status.types.ts, then delete this.
const KNOWN_GAPS = ["status-utils -> status-i18n"];

type Item = {
  name: string;
  files?: { path: string }[];
  registryDependencies?: string[];
  dependencies?: string[];
};

const { items } = JSON.parse(
  readFileSync(join(REPO_ROOT, UI, "registry.json"), "utf8"),
) as { items: Item[] };

const problems: string[] = [];

/** Published file (without extension) → the item that ships it. */
const owner = new Map<string, string>();
for (const item of items) {
  for (const file of item.files ?? []) {
    if (!existsSync(join(REPO_ROOT, UI, file.path))) {
      problems.push(`${item.name}: ${file.path} does not exist`);
    }
    owner.set(
      file.path.replace(/^src\//, "").replace(/\.tsx?$/, ""),
      item.name,
    );
  }
}

const blockFiles = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", `${UI}/${BLOCKS}`],
  {
    cwd: REPO_ROOT,
    encoding: "utf8",
  },
)
  .split("\n")
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => f.slice(UI.length + 1));

for (const file of blockFiles) {
  if (!owner.has(file.replace(/^src\//, "").replace(/\.tsx?$/, ""))) {
    problems.push(
      `${file} is not in registry.json; consumers cannot install it`,
    );
  }
}

const packageName = (spec: string) =>
  spec.startsWith("@")
    ? spec.split("/").slice(0, 2).join("/")
    : spec.split("/")[0];
const withoutVersion = (dep: string) => dep.replace(/(?!^)@[^/]*$/, "");

for (const item of items) {
  const registryDeps = new Set(item.registryDependencies ?? []);
  const npmDeps = new Set((item.dependencies ?? []).map(withoutVersion));
  const usedRegistry = new Set<string>();
  const usedNpm = new Set<string>();

  for (const file of item.files ?? []) {
    const path = join(REPO_ROOT, UI, file.path);
    if (!existsSync(path)) continue;
    for (const match of readFileSync(path, "utf8").matchAll(
      /^(?:import|export)\s(?:[^;]*?from\s+)?"([^"]+)"/gm,
    )) {
      const spec = match[1];
      if (IMPLICIT.includes(spec)) continue;
      if (spec.startsWith(".") || spec.startsWith("@/")) {
        problems.push(
          `${item.name}: ${file.path} imports "${spec}"; use the ${INTERNAL}… path, which the build rewrites for consumers`,
        );
      } else if (spec.startsWith(`${INTERNAL}components/ui/`)) {
        // A stock shadcn primitive: resolved from the consumer's own install.
        usedRegistry.add(spec.slice(`${INTERNAL}components/ui/`.length));
      } else if (spec.startsWith(INTERNAL)) {
        const target = owner.get(spec.slice(INTERNAL.length));
        if (!target) {
          problems.push(
            `${item.name}: ${file.path} imports "${spec}", which no registry item ships`,
          );
        } else if (target !== item.name) {
          usedRegistry.add(target);
        }
      } else {
        usedNpm.add(packageName(spec));
      }
    }
  }

  // Bundles list other items and ship no file of their own.
  if (!item.files?.length) continue;
  const key = (dep: string) => `${item.name} -> ${dep}`;
  const missingRegistry = [...usedRegistry]
    .filter((n) => !registryDeps.has(n) && !KNOWN_GAPS.includes(key(n)))
    .sort();
  if (missingRegistry.length > 0) {
    problems.push(
      `${item.name} registryDependencies: add ${missingRegistry.join(", ")}`,
    );
  }
  // `sonner` is both an npm package and a shadcn component that installs it.
  const missingNpm = [...usedNpm]
    .filter((n) => !npmDeps.has(n) && !registryDeps.has(n))
    .sort();
  if (missingNpm.length > 0) {
    problems.push(`${item.name} dependencies: add ${missingNpm.join(", ")}`);
  }
}

if (problems.length > 0) {
  console.error("packages/ui/registry.json is out of date:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`registry.json matches the blocks (${items.length} items).`);
