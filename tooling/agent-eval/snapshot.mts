/**
 * Builds one parentless commit per condition, under `refs/agent-eval/`.
 *
 * The commits are made with git plumbing on a private index, so the working
 * tree and the current branch are never touched. They carry no history: a run
 * that could read history could read another condition's text.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Condition, type EvalSpec, git } from "./lib.mts";

// Fixed identity and date: the same text always gives the same commit, and the
// maintainer's name stays out of the clones.
const IDENTITY = {
  GIT_AUTHOR_NAME: "agent-eval",
  GIT_AUTHOR_EMAIL: "agent-eval@localhost",
  GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "agent-eval",
  GIT_COMMITTER_EMAIL: "agent-eval@localhost",
  GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
};

// The harness holds every task's hidden tests and a reference solution. No
// run may see it, so it is absent from every snapshot.
const ANSWER_KEY = ["tooling/agent-eval", ".agents/skills/agent-eval"];

export const snapshotRef = (name: string, cond: string) =>
  `refs/agent-eval/${name}/${cond}`;

function snapshot(base: string, condition: Condition, label: string): string {
  const dir = mkdtempSync(join(tmpdir(), "agent-eval-index-"));
  const env = { ...IDENTITY, GIT_INDEX_FILE: join(dir, "index") };
  try {
    git(["read-tree", base], { env });
    git(
      [
        "rm",
        "--cached",
        "-r",
        "--quiet",
        "--ignore-unmatch",
        "--",
        ...ANSWER_KEY,
      ],
      {
        env,
      },
    );
    for (const path of condition.remove ?? []) {
      if (!git(["ls-files", "--", path], { env }).trim()) {
        throw new Error(`${label}: nothing to remove at "${path}"`);
      }
      git(["rm", "--cached", "-r", "--quiet", "--", path], { env });
    }
    for (const path of Object.keys(condition.dropLines ?? {})) {
      if (
        ANSWER_KEY.some((key) => path === key || path.startsWith(`${key}/`))
      ) {
        throw new Error(
          `${label}: dropLines may not touch the harness at "${path}"`,
        );
      }
    }
    for (const [path, pattern] of Object.entries(condition.dropLines ?? {})) {
      const drop = new RegExp(pattern);
      const before = git(["show", `${base}:${path}`]).split("\n");
      const after = before.filter((line) => !drop.test(line));
      if (after.length === before.length) {
        throw new Error(`${label}: /${pattern}/ matches no line of ${path}`);
      }
      const blob = git(["hash-object", "-w", "--stdin"], {
        input: after.join("\n"),
      }).trim();
      git(["update-index", "--cacheinfo", `100644,${blob},${path}`], { env });
    }
    const tree = git(["write-tree"], { env }).trim();
    return git(["commit-tree", tree, "-m", `agent-eval ${label}`], {
      env,
    }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * One snapshot per condition of the committed tree at `HEAD`, plus `base`: the
 * tree as it is, which the self-test applies the reference patches to.
 */
export function buildSnapshots(spec: EvalSpec): {
  base: string;
  snapshots: Record<string, string>;
} {
  if (git(["status", "--porcelain"]).trim()) {
    throw new Error(
      "the working tree has uncommitted changes; snapshots are built from HEAD, so commit or stash first",
    );
  }
  const base = git(["rev-parse", "HEAD"]).trim();
  const snapshots: Record<string, string> = {};
  const conditions = { base: {}, ...spec.conditions };
  for (const [cond, condition] of Object.entries(conditions)) {
    const commit = snapshot(base, condition, `${spec.name}/${cond}`);
    git(["update-ref", snapshotRef(spec.name, cond), commit]);
    snapshots[cond] = commit;
  }
  // Two conditions with the same tree would compare a text with itself.
  const seen = new Map<string, string>();
  for (const [cond, commit] of Object.entries(snapshots)) {
    if (cond === "base") continue;
    const tree = git(["rev-parse", `${commit}^{tree}`]).trim();
    const twin = seen.get(tree);
    if (twin) {
      throw new Error(`conditions "${twin}" and "${cond}" are the same tree`);
    }
    seen.set(tree, cond);
  }
  return { base, snapshots };
}

/** Paths present in the snapshot under `prefix`, one level deep. */
export function snapshotDirs(commit: string, prefix: string): string[] {
  try {
    return git(["ls-tree", "-d", "--name-only", `${commit}:${prefix}`])
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function snapshotFile(commit: string, path: string): string | null {
  try {
    return git(["show", `${commit}:${path}`]);
  } catch {
    return null;
  }
}
