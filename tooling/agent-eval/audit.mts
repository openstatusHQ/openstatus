/**
 * Reads a run's transcript for what it was given and what it opened, and
 * reports a leak when a run reached text its condition removed, or anything
 * outside its own clone.
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  type Assignment,
  type EvalSpec,
  HOME,
  REPO_ROOT,
  cloneDir,
  evalDir,
} from "./lib.mts";

// A Bash command that ran and failed reports its exit code; any other error is
// the permission layer refusing it, and a refused command never ran.
const ran = (
  name: string | undefined,
  isError: boolean | undefined,
  result: string,
) => !isError || (name === "Bash" && /^Exit code \d+/.test(result));

const INSTRUCTION_PATH =
  /[\w./-]*(?:AGENTS|CLAUDE|REVIEW|DESIGN|SKILL)\.md|[\w./-]*docs\/adr\/[\w.-]+/g;

type Block = {
  type: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  is_error?: boolean;
  content?: string | { text?: string }[];
};

type Event = {
  type?: string;
  subtype?: string;
  skills?: string[];
  mcp_servers?: unknown[];
  num_turns?: number;
  total_cost_usd?: number;
  message?: { content?: Block[] };
};

export type Audit = Assignment & {
  /** Skills the session was offered, as its first event lists them. */
  skillsListed: string[];
  skillsInvoked: string[];
  /** Instruction files a tool call returned content for. */
  opened: string[];
  leaks: string[];
  mcpServers: number;
  turns: number | null;
  costUsd: number | null;
};

const WHOLE_INSTRUCTION_PATH = new RegExp(`^(?:${INSTRUCTION_PATH.source})$`);

/**
 * Paths a tool call names, resolved: absolute ones as they are, relative ones
 * against the working directory. The Bash tool keeps that directory between
 * calls, so `state.cwd` follows every `cd`; the result is approximate for Bash
 * and exact for the file tools.
 */
function resolvedPaths(
  clone: string,
  name: string | undefined,
  input: Record<string, unknown>,
  state: { cwd: string; dirs?: Set<string> },
): string[] {
  if (name !== "Bash") {
    return ["file_path", "path", "notebook_path"]
      .map((key) => input[key])
      .filter((value): value is string => typeof value === "string")
      .map((value) => resolve(state.cwd, value));
  }
  const paths: string[] = [];
  // Split at command separators, so a `cd` applies to what follows it.
  for (const part of String(input.command ?? "").split(/&&|\|\||;|\n/)) {
    const cd = /^\s*cd\s+("[^"]+"|'[^']+'|\S+)\s*$/.exec(part)?.[1];
    if (cd) {
      const target = resolve(state.cwd, cd.replaceAll(/^["']|["']$/g, ""));
      const inside = target === clone || target.startsWith(`${clone}/`);
      // A `cd` into a directory the snapshot lacks failed, so the shell stayed.
      const exists =
        !state.dirs ||
        target === clone ||
        state.dirs.has(target.slice(clone.length + 1));
      // Claude Code keeps a new directory only inside the project.
      if (inside && exists) state.cwd = target;
      else if (!inside) paths.push(target);
      continue;
    }
    for (const token of part.match(/(?:\.{1,2}\/|\/)[\w./@-]+/g) ?? []) {
      paths.push(resolve(state.cwd, token));
    }
    // A bare instruction path (`AGENTS.md`, `apps/web/AGENTS.md`) is relative
    // to the directory this segment runs in.
    for (const hit of part.match(INSTRUCTION_PATH) ?? []) {
      if (!/^\.{1,2}\//.test(hit) && !hit.startsWith("/")) {
        paths.push(resolve(state.cwd, hit));
      }
    }
  }
  return paths;
}

const text = (block: Block) =>
  typeof block.content === "string"
    ? block.content
    : (block.content ?? []).map((part) => part.text ?? "").join("");

/**
 * `dirs`, when given, lists the snapshot's directories (repo-relative), so a
 * `cd` into one that does not exist is known to have failed.
 */
export function auditRun(
  spec: EvalSpec,
  run: Assignment,
  dirs?: Set<string>,
): Audit | null {
  const file = join(evalDir(spec.name), "runs", run.id, "transcript.jsonl");
  if (!existsSync(file)) return null;
  const clone = cloneDir(spec.name, run.id);
  const removed = spec.conditions[run.cond]?.remove ?? [];
  const calls = new Map<string, Block>();
  const state = { cwd: clone, dirs };
  const opened = new Set<string>();
  const leaks = new Set<string>();
  const audit: Audit = {
    ...run,
    skillsListed: [],
    skillsInvoked: [],
    opened: [],
    leaks: [],
    mcpServers: 0,
    turns: null,
    costUsd: null,
  };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let event: Event;
    try {
      event = JSON.parse(line) as Event;
    } catch {
      continue;
    }
    if (event.type === "system" && event.subtype === "init") {
      audit.skillsListed = event.skills ?? [];
      audit.mcpServers = event.mcp_servers?.length ?? 0;
    }
    if (event.type === "result") {
      audit.turns = event.num_turns ?? null;
      audit.costUsd = event.total_cost_usd ?? null;
    }
    for (const block of event.message?.content ?? []) {
      if (block.type === "tool_use" && block.id) {
        if (block.name === "Skill") {
          audit.skillsInvoked.push(String(block.input?.skill));
        }
        calls.set(block.id, block);
        continue;
      }
      if (block.type !== "tool_result" || !block.tool_use_id) continue;
      const call = calls.get(block.tool_use_id);
      if (!call) continue;
      const result = text(block).slice(0, 300);
      // A refused call never ran: no read, no `cd`.
      if (!ran(call.name, block.is_error, result)) continue;
      const input = call.input ?? {};
      const target = Object.values(input)
        .filter((value) => typeof value === "string")
        .join(" ");
      // The main checkout, the results, or another run's clone, named outright
      // or reached through `../`.
      const outside = target
        .replaceAll(clone, "")
        .match(new RegExp(`(?:${REPO_ROOT}|${HOME})[\\w./-]*`, "g"));
      for (const path of outside ?? []) leaks.add(`reached ${path}`);
      const resolved = resolvedPaths(clone, call.name, input, state);
      for (const path of resolved) {
        const harnessArea =
          path === REPO_ROOT ||
          path.startsWith(`${REPO_ROOT}/`) ||
          path.startsWith(`${HOME}/`);
        if (harnessArea && path !== clone && !path.startsWith(`${clone}/`)) {
          leaks.add(`reached ${path}`);
        }
      }
      if (call.name !== "Read" && call.name !== "Bash") continue;
      if (block.is_error || /No such file|does not exist/i.test(result))
        continue;
      for (const path of resolved) {
        if (!path.startsWith(`${clone}/`)) continue;
        const relative = path.slice(clone.length + 1);
        if (WHOLE_INSTRUCTION_PATH.test(relative)) opened.add(relative);
      }
    }
  }
  audit.opened = [...opened].sort();
  for (const path of removed) {
    if (
      audit.opened.some((hit) => hit === path || hit.startsWith(`${path}/`))
    ) {
      leaks.add(`opened removed ${path}`);
    }
    const skill = /^\.agents\/skills\/([\w-]+)$/.exec(path)?.[1];
    if (skill && audit.skillsListed.includes(skill)) {
      leaks.add(`was offered removed skill ${skill}`);
    }
  }
  if (audit.mcpServers > 0) leaks.add("had an MCP server");
  audit.leaks = [...leaks];
  return audit;
}
