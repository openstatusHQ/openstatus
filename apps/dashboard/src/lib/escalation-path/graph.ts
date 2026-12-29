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
// close under the last step of its list, so it reads as that list's end
const TAIL_GAP = 12;

export const STEP_WIDTH = SIZE.w;
export const STEP_HEIGHT = SIZE.h;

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
  /** The room above it in a stack, when not the usual. */
  gap?: number;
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

  const skips = new Map<string, number>();
  const tails = new Set<string>();

  const link = (source: string, target: string) => {
    // one "+" above each step, however many edges arrive there
    const at = steps.get(target)?.at;
    const insert = at && !hasInsert.has(target);
    if (insert) hasInsert.add(target);
    const reach = skips.get(source);
    edges.push({
      id: `${source}>${target}`,
      source,
      target,
      type: reach === undefined ? "insert" : "gutter",
      ...(reach === undefined ? {} : { sourceHandle: "skip-out" }),
      data: {
        ...(insert ? { at } : {}),
        reach,
        // where the edge turns: halfway down the room above its target
        lift: (tails.has(target) ? TAIL_GAP : GAP_Y) / 2,
      },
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

  const gapOf = (box: Box) => box.gap ?? GAP_Y;

  const stack = (boxes: Box[]): Box => {
    const w = Math.max(0, ...boxes.map((b) => b.w));
    boxes.slice(1).forEach((box, i) => {
      for (const exit of boxes[i]?.exits ?? []) link(exit, box.entry);
    });
    return {
      w,
      h: boxes.reduce((sum, b, i) => sum + b.h + (i ? gapOf(b) : 0), 0),
      entry: boxes[0]?.entry ?? "",
      // once one box ends the run, the ones below it lead nowhere either
      exits: boxes.some((b) => b.exits.length === 0)
        ? []
        : (boxes.at(-1)?.exits ?? []),
      place: (x, y) => {
        let top = y;
        boxes.forEach((box, i) => {
          if (i) top += gapOf(box);
          box.place(x + (w - box.w) / 2, top);
          top += box.h;
        });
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
  const listOf = (list: Step[], ref: ListRef): Box => {
    const at = { ref, index: list.length };
    const tail = (): Box => {
      tails.add(tailId(ref));
      return {
        ...leaf(tailId(ref), "tail", { at }, { w: TAIL, h: TAIL }),
        gap: TAIL_GAP,
      };
    };
    // an empty list is invalid, and this is the way out of it
    if (list.length === 0) return tail();
    const body = seq(list, ref);
    // nothing runs after an end
    return body.exits.length === 0 ? body : stack([body, tail()]);
  };

  const armOf = (head: Box, list: Step[], ref: ListRef): Box =>
    stack([head, listOf(list, ref)]);

  const one = (step: Step, at: Position): Box => {
    const size = SIZE;
    const self = leaf(step.id, "step", { step, at }, size, step.type !== "end");
    if (step.type === "repeat") {
      const ref = { parent: step.id, slot: "steps" };
      const body = listOf(step.steps, ref);
      const inner = stack([self, body]);
      // how far the gutter is from the header, past the widest step of the round
      const reach = (inner.w - size.w) / 2 + LOOP / 2;
      const ends = body.exits.length === 0;
      // one edge back up, from where the round ends; none when it ends the run
      if (!ends) {
        edges.push({
          id: `${step.id}>loop`,
          source: tailId(ref),
          target: step.id,
          type: "gutter",
          sourceHandle: "loop-out",
          targetHandle: "loop-in",
          data: { reach, label: `×${step.maxIterations}` },
        });
      }
      // a stopWhen that already holds skips the rounds: the one way past a
      // round that ends the run
      const skip = ends && step.stopWhen !== undefined;
      if (skip) skips.set(step.id, reach);
      return {
        ...inner,
        // a gutter on both sides keeps the round in line with the steps around it
        w: inner.w + LOOP * 2,
        exits: skip ? [step.id] : inner.exits,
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
  const root = draft.steps.length > 0 ? [seq(draft.steps, ROOT)] : [];
  stack([trigger, ...root, add]).place(0, 0);
  return { nodes, edges, steps, arms };
}

export type Graph = ReturnType<typeof buildGraph>;
