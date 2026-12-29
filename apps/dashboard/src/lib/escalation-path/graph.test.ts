import {
  type EscalationPathDefinition,
  normalizeEscalationPath,
} from "@openstatus/escalation";
import { describe, expect, it } from "vitest";

import {
  type Point,
  gutterRoute,
  insertRoute,
} from "@/components/content/flow/route";

import { type Draft, draftIssues, stepOffsets } from "./draft";
import { buildGraph } from "./graph";

type RawStep = EscalationPathDefinition["steps"][number];

// mulberry32: the same paths on every run
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const when = {
  type: "field",
  path: "severity",
  op: "eq",
  value: "critical",
} as const;

/** A path of any shape; with `broken`, lists the schema rejects for being empty too. */
function path(seed: number, broken: boolean): Draft {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const list = (depth: number): RawStep[] =>
    Array.from({ length: broken && next() < 0.15 ? 0 : 1 + pick(3) }, () =>
      step(depth),
    );
  const step = (depth: number): RawStep => {
    const roll = next();
    if (depth < 3 && roll < 0.2) {
      return {
        type: "branch",
        cases: Array.from({ length: 1 + pick(3) }, () => ({
          when,
          then: list(depth + 1),
        })),
        ...(next() < 0.6 ? { else: next() < 0.2 ? [] : list(depth + 1) } : {}),
      };
    }
    if (depth < 3 && roll < 0.4) {
      return {
        type: "repeat",
        maxIterations: 1 + pick(4),
        ...(next() < 0.3 ? { stopWhen: when } : {}),
        steps: list(depth + 1),
      };
    }
    if (roll < 0.55) return { type: "end" };
    if (roll < 0.75) return { type: "wait", duration: "5m" };
    if (roll < 0.8) {
      return { type: "wait_until", workingHours: "business", maxWait: "1h" };
    }
    return {
      type: "notify",
      urgency: "high",
      targets: [{ type: "channel", notificationId: 1 }],
    };
  };
  return normalizeEscalationPath({
    schemaVersion: 1,
    timezone: "Europe/Berlin",
    steps: [step(0), ...list(0)],
  });
}

type Rect = { id: string; x: number; y: number; w: number; h: number };

function check(draft: Draft) {
  const graph = buildGraph(draft);
  const rects = graph.nodes.map((n) => ({
    id: n.id,
    x: n.position.x,
    y: n.position.y,
    w: n.width ?? 0,
    h: n.height ?? 0,
  }));
  const byId = new Map(rects.map((r) => [r.id, r]));
  const problems: string[] = [];

  if (byId.size !== rects.length) problems.push("a node id is used twice");
  if (new Set(graph.edges.map((e) => e.id)).size !== graph.edges.length) {
    problems.push("an edge id is used twice");
  }

  const inside = (a: Rect, b: Rect) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  rects.forEach((a, i) => {
    for (const b of rects.slice(i + 1)) {
      if (inside(a, b)) problems.push(`${a.id} overlaps ${b.id}`);
    }
  });

  for (const edge of graph.edges) {
    const s = byId.get(edge.source);
    const t = byId.get(edge.target);
    if (!s || !t) {
      problems.push(`${edge.id} has a missing end`);
      continue;
    }
    const top: Point = [t.x + t.w / 2, t.y];
    // safe because buildGraph sets `lift` on every edge that enters from above
    const lift = (edge.data as { lift?: number }).lift ?? 0;
    let route: Point[];
    if (edge.type === "insert") {
      route = insertRoute([s.x + s.w / 2, s.y + s.h], top, lift);
    } else {
      // safe because buildGraph sets `reach` on every "gutter" edge
      const reach = (edge.data as { reach: number }).reach;
      route =
        edge.sourceHandle === "loop-out"
          ? gutterRoute([s.x, s.y + s.h / 2], [t.x, t.y + t.h / 2], {
              reach,
              lift,
              back: true,
            })
          : gutterRoute([s.x + s.w, s.y + s.h / 2], top, {
              reach,
              lift,
              back: false,
            });
    }
    if (
      edge.type === "insert" &&
      route.some((p, i) => p[1] < (route[i - 1]?.[1] ?? p[1]))
    ) {
      problems.push(`${edge.id} doubles back`);
    }
    route.slice(1).forEach((b, i) => {
      // safe because slice(1) starts one after route[i]
      const a = route[i] as Point;
      const line = {
        id: edge.id,
        x: Math.min(a[0], b[0]) - 0.5,
        y: Math.min(a[1], b[1]) - 0.5,
        w: Math.abs(a[0] - b[0]) + 1,
        h: Math.abs(a[1] - b[1]) + 1,
      };
      for (const rect of rects) {
        if (rect.id === edge.source || rect.id === edge.target) continue;
        if (inside(line, rect)) problems.push(`${edge.id} crosses ${rect.id}`);
      }
    });
  }

  // a step nothing leads to is the first one of its list that never runs
  const entered = new Set(
    graph.edges
      .filter((e) => e.sourceHandle !== "loop-out")
      .map((e) => e.target),
  );
  const orphans = [...graph.steps.keys()].filter((id) => !entered.has(id));
  const flagged = new Set(
    draftIssues(draft)
      .filter((issue) => issue.code === "unreachable_step")
      .map((issue) => issue.nodeId),
  );
  const firsts = new Map<string, { id: string; index: number }>();
  for (const [id, { at }] of graph.steps) {
    if (!flagged.has(id)) continue;
    const key = `${at.ref.parent}/${at.ref.slot}`;
    const first = firsts.get(key);
    if (!first || at.index < first.index)
      firsts.set(key, { id, index: at.index });
  }
  const firstOfList = [...firsts.values()].map((f) => f.id);
  if (
    orphans.some((id) => !flagged.has(id)) ||
    firstOfList.some((id) => entered.has(id))
  ) {
    problems.push(
      `nothing leads to [${orphans}], never runs [${[...flagged]}]`,
    );
  }

  // a step never runs if it is flagged, or sits inside a step that is
  const dead = (id: string): boolean => {
    const parent = graph.steps.get(id)?.at.ref.parent;
    return flagged.has(id) || (parent ? dead(parent) : false);
  };
  const times = stepOffsets(draft);
  for (const id of graph.steps.keys()) {
    if (times.has(id) === dead(id)) {
      problems.push(
        `${id} ${dead(id) ? "never runs but has" : "runs but has no"} time`,
      );
    }
  }

  // the end of each list adds to that list, after its last step
  for (const node of graph.nodes) {
    if (node.type !== "tail") continue;
    // safe because buildGraph gives every "tail" node this data
    const at = node.data.at as {
      ref: { parent: string; slot: string };
      index: number;
    };
    const count = [...graph.steps.values()].filter(
      (s) => s.at.ref.parent === at.ref.parent && s.at.ref.slot === at.ref.slot,
    ).length;
    if (
      node.id !== `::tail:${at.ref.parent}:${at.ref.slot}` ||
      at.index !== count
    ) {
      problems.push(`${node.id} adds at ${at.index} of ${count}`);
    }
  }

  // every step that runs has one place above it to add a step
  for (const id of graph.steps.keys()) {
    const adds = graph.edges.filter(
      (e) => e.target === id && (e.data as { at?: unknown } | undefined)?.at,
    ).length;
    if (adds !== (entered.has(id) ? 1 : 0)) {
      problems.push(`${id} has ${adds} places to add a step above it`);
    }
  }
  return problems;
}

describe("the canvas, on paths of any shape", () => {
  it("keeps nodes apart, edges clear of them, and agrees with the engine on what never runs", () => {
    for (let seed = 1; seed <= 600; seed++) {
      expect({ seed, problems: check(path(seed, false)) }).toEqual({
        seed,
        problems: [],
      });
    }
  });

  it("still lays out a path with empty lists, each with a place to add a step", () => {
    for (let seed = 1; seed <= 300; seed++) {
      expect({ seed, problems: check(path(seed, true)) }).toEqual({
        seed,
        problems: [],
      });
    }
  });
});
