/**
 * Reads a run's transcript for what it was given and what it opened, and
 * reports a leak when a run reached text its condition removed, or anything
 * outside its own clone.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type Assignment,
  type EvalSpec,
  HOME,
  REPO_ROOT,
  cloneDir,
  evalDir,
} from "./lib.mts";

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

const text = (block: Block) =>
  typeof block.content === "string"
    ? block.content
    : (block.content ?? []).map((part) => part.text ?? "").join("");

export function auditRun(spec: EvalSpec, run: Assignment): Audit | null {
  const file = join(evalDir(spec.name), "runs", run.id, "transcript.jsonl");
  if (!existsSync(file)) return null;
  const clone = cloneDir(spec.name, run.id);
  const removed = spec.conditions[run.cond]?.remove ?? [];
  const pending = new Map<string, string[]>();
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
        const input = block.input ?? {};
        if (block.name === "Skill")
          audit.skillsInvoked.push(String(input.skill));
        const target = Object.values(input)
          .filter((value) => typeof value === "string")
          .join(" ");
        // The main checkout, the results, or another run's clone.
        const outside = target
          .replaceAll(clone, "")
          .match(new RegExp(`(?:${REPO_ROOT}|${HOME})[\\w./-]*`, "g"));
        for (const path of outside ?? []) leaks.add(`reached ${path}`);
        if (block.name === "Read" || block.name === "Bash") {
          const hits = (target.match(INSTRUCTION_PATH) ?? []).map((hit) =>
            hit.replace(`${clone}/`, ""),
          );
          if (hits.length > 0) pending.set(block.id, hits);
        }
      }
      if (block.type === "tool_result" && block.tool_use_id) {
        const hits = pending.get(block.tool_use_id);
        if (!hits) continue;
        const missing =
          block.is_error ||
          /No such file|does not exist/i.test(text(block).slice(0, 200));
        if (!missing) for (const hit of hits) opened.add(hit);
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
