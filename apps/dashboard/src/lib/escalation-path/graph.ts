import type { Condition } from "@openstatus/escalation";
import type { Edge, Node } from "@xyflow/react";

import {
  type Draft,
  type ListRef,
  type Position,
  ROOT,
  type Step,
  caseSlot,
} from "./draft";

const PILL_H = 28;
const GAP_X = 24;
const LOOP = 40;
// One size for every step, so the layout needs no measuring pass.
const SIZE = { w: 216, h: 36 };
const GAP_Y = 32;
// a step id is a slug, so it can never be one of these
export const TRIGGER_ID = "::trigger";
const ADD_ID = "::add";
const tailId = (ref: ListRef) => `::tail:${ref.parent}:${ref.slot}`;
const TAIL = 20;

export const STEP_WIDTH = SIZE.w;
export const STEP_HEIGHT = SIZE.h;
export const STEP_GAP = GAP_Y;

export type ArmData =
  | {
      kind: "case";
      branchId: string;
      caseId: string;
      when: Condition;
      first: boolean;
      only: boolean;
    }
  | { kind: "else"; branchId: string; empty: boolean };

type Box = {
  w: number;
  h: number;
  entry: string;
  /** Nodes the next step hangs off; none after an `end`. */
  exits: string[];
  place: (x: number, y: number) => void;
};

/** The path laid out top-down: branch arms side by side, a repeat with one edge back up. */
export function buildGraph(draft: Draft) {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const steps = new Map<string, { step: Step; at: Position }>();
  const hasInsert = new Set<string>();
  const arms = new Map<string, ArmData>();
  const stepW = SIZE.w;

  const link = (source: string, target: string, extra?: Partial<Edge>) => {
    // one "+" above each step, however many edges arrive there
    const at = steps.get(target)?.at;
    const insert = at && !extra && !hasInsert.has(target);
    if (insert) hasInsert.add(target);
    edges.push({
      id: `${source}>${target}`,
      source,
      target,
      type: insert ? "insert" : "smoothstep",
      ...(insert ? { data: { at } } : {}),
      ...extra,
    });
  };

  const leaf = (
    id: string,
    type: string,
    data: Record<string, unknown>,
    size: { w: number; h: number },
    exits = true,
  ): Box => ({
    ...size,
    entry: id,
    exits: exits ? [id] : [],
    place: (x, y) =>
      nodes.push({
        id,
        type,
        data,
        position: { x, y },
        width: size.w,
        height: size.h,
        // nothing is draggable or selectable, so the library turns pointer events off
        style: { pointerEvents: "all" },
      }),
  });

  const stack = (boxes: Box[]): Box => {
    const w = Math.max(...boxes.map((b) => b.w));
    boxes.slice(1).forEach((box, i) => {
      for (const exit of boxes[i]?.exits ?? []) link(exit, box.entry);
    });
    return {
      w,
      h: boxes.reduce((sum, b) => sum + b.h, 0) + GAP_Y * (boxes.length - 1),
      entry: boxes[0]?.entry ?? "",
      exits: boxes.at(-1)?.exits ?? [],
      place: (x, y) => {
        let top = y;
        for (const box of boxes) {
          box.place(x + (w - box.w) / 2, top);
          top += box.h + GAP_Y;
        }
      },
    };
  };

  // Registered before any edge is drawn, so an edge knows where it inserts.
  const register = (list: Step[], ref: ListRef) => {
    list.forEach((step, index) => {
      steps.set(step.id, { step, at: { ref, index, count: list.length } });
      if (step.type === "repeat") {
        register(step.steps, { parent: step.id, slot: "steps" });
      }
      if (step.type === "branch") {
        for (const c of step.cases) {
          register(c.then, { parent: step.id, slot: caseSlot(c.id) });
        }
        if (step.else) {
          register(step.else, { parent: step.id, slot: "else" });
        }
      }
    });
  };
  register(draft.steps, ROOT);

  const seq = (list: Step[], ref: ListRef): Box =>
    stack(
      list.map((step, index) => one(step, { ref, index, count: list.length })),
    );

  const pill = (id: string, data: ArmData) => {
    arms.set(id, data);
    return leaf(id, "arm", data, { w: stepW, h: PILL_H });
  };

  // The "+" that ends a nested list. The one on the edge below it adds after
  // the whole branch or repeat, so without this a list could not grow at its end.
  const withTail = (body: Box, list: Step[], ref: ListRef): Box => {
    // nothing runs after an end
    if (body.exits.length === 0) return body;
    const at = { ref, index: list.length };
    const size = { w: TAIL, h: TAIL };
    return stack([body, leaf(tailId(ref), "tail", { at }, size)]);
  };

  const armOf = (head: Box, list: Step[], ref: ListRef): Box =>
    stack([head, withTail(seq(list, ref), list, ref)]);

  const one = (step: Step, at: Position): Box => {
    const size = SIZE;
    const self = leaf(step.id, "step", { step, at }, size, step.type !== "end");
    if (step.type === "repeat") {
      const ref = { parent: step.id, slot: "steps" };
      const body = withTail(seq(step.steps, ref), step.steps, ref);
      const inner = stack([self, body]);
      // one edge back up, from where the round ends; none when it ends the run
      if (body.exits.length > 0) {
        link(tailId(ref), step.id, {
          id: `${step.id}>loop`,
          sourceHandle: "loop-out",
          targetHandle: "loop-in",
          label: `×${step.maxIterations}`,
          style: { strokeDasharray: "4 4" },
        });
      }
      return {
        ...inner,
        w: inner.w + LOOP,
        place: (x, y) => inner.place(x + LOOP, y),
      };
    }
    if (step.type === "branch") {
      const arms = [
        ...step.cases.map((c, i) =>
          armOf(
            pill(`${c.id}:arm`, {
              kind: "case",
              branchId: step.id,
              caseId: c.id,
              when: c.when,
              first: i === 0,
              only: step.cases.length === 1,
            }),
            c.then,
            { parent: step.id, slot: caseSlot(c.id) },
          ),
        ),
        // an empty list runs nothing: the same as no otherwise at all
        step.else?.length
          ? armOf(
              pill(`${step.id}:else`, {
                kind: "else",
                branchId: step.id,
                empty: false,
              }),
              step.else,
              { parent: step.id, slot: "else" },
            )
          : pill(`${step.id}:else`, {
              kind: "else",
              branchId: step.id,
              empty: true,
            }),
      ];
      for (const arm of arms) link(step.id, arm.entry);
      const armsW =
        arms.reduce((sum, a) => sum + a.w, 0) + GAP_X * (arms.length - 1);
      const w = Math.max(size.w, armsW);
      return {
        w,
        h: size.h + GAP_Y + Math.max(...arms.map((a) => a.h)),
        entry: step.id,
        exits: arms.flatMap((a) => a.exits),
        place: (x, y) => {
          self.place(x + (w - size.w) / 2, y);
          let left = x + (w - armsW) / 2;
          for (const arm of arms) {
            arm.place(left, y + size.h + GAP_Y);
            left += arm.w + GAP_X;
          }
        },
      };
    }
    return self;
  };

  const trigger = leaf(TRIGGER_ID, "trigger", {}, { w: stepW, h: 56 });
  const add = leaf(ADD_ID, "add", {}, { w: stepW, h: 32 });
  stack([trigger, seq(draft.steps, ROOT), add]).place(0, 0);
  return { nodes, edges, steps, arms };
}

export type Graph = ReturnType<typeof buildGraph>;
