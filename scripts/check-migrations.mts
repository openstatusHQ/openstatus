/**
 * Fails when a branch adds more than one migration file. Stacked migrations
 * conflict on the journal with every other open pull request; regenerate one
 * file instead (`pnpm --filter @openstatus/db generate` after deleting yours).
 *
 * Compares against `origin/main`, or the ref given with `--base`. Without that
 * ref (a shallow clone) there is nothing to compare and the check passes.
 *
 * Runs on node's native type stripping, so it needs no build step.
 */

import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = "packages/db/drizzle";

const flag = process.argv.indexOf("--base");
const base = flag === -1 ? "origin/main" : process.argv[flag + 1];

function git(...args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
}

const tree = git("ls-tree", "--name-only", `${base}:${MIGRATIONS}`);
if (tree === undefined) {
  console.log(`No ${base} to compare with; skipped the migration count.`);
  process.exit(0);
}

const before = new Set(tree.split("\n"));
const added = readdirSync(join(REPO_ROOT, MIGRATIONS))
  .filter((file) => file.endsWith(".sql") && !before.has(file))
  .sort();

if (added.length > 1) {
  console.error(
    `This branch adds ${added.length} migration files; a pull request carries one:`,
  );
  for (const file of added) console.error(`  ${MIGRATIONS}/${file}`);
  console.error(
    "  Delete them and their journal entries, then regenerate a single migration.",
  );
  process.exit(1);
}
console.log(
  added.length === 1 ? `One new migration (${added[0]}).` : "No new migration.",
);
