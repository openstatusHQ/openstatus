import { describe, expect, it } from "vitest";

import {
  ROOT,
  draftIssues,
  insertStep,
  moveStep,
  newStep,
  removeStep,
  setElse,
  setTrigger,
  starterDefinition,
  stepOffsets,
  triggerMode,
  updateStep,
} from "./draft";
import { buildGraph } from "./graph";
import { issueText } from "./text";

const base = () => starterDefinition("Europe/Berlin", 1);

describe("escalation path draft", () => {
  it("starts valid, with one notify step", () => {
    const draft = base();
    expect(draft.steps.map((s) => s.type)).toEqual(["notify"]);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("inserts, moves and removes steps in a nested list", () => {
    const repeat = newStep("repeat", base());
    let draft = insertStep(base(), ROOT, 1, repeat);
    const end = newStep("end", draft);
    draft = insertStep(draft, { parent: repeat.id, slot: "steps" }, 2, end);
    draft = moveStep(draft, end.id, -1);
    const body = draft.steps[1];
    expect(body?.type === "repeat" && body.steps.map((s) => s.type)).toEqual([
      "notify",
      "end",
      "wait",
    ]);
    draft = removeStep(draft, end.id);
    expect(buildGraph(draft).steps.has(end.id)).toBe(false);
  });

  it("reports an empty notify as an error on its step, in plain words", () => {
    const step = newStep("notify", base());
    const [issue] = draftIssues(insertStep(base(), ROOT, 1, step));
    expect(issue).toMatchObject({ severity: "error", nodeId: step.id });
    expect(issue && issueText(issue)).toBe(
      "Pick at least one channel to notify.",
    );
  });

  it("counts a wait into the offset of the steps after it", () => {
    const wait = newStep("wait", base());
    const last = newStep("end", base());
    let draft = insertStep(base(), ROOT, 1, wait);
    draft = insertStep(draft, ROOT, 2, last);
    draft = updateStep(draft, wait.id, (s) =>
      s.type === "wait" ? { ...s, duration: "1h30m" } : s,
    );
    expect(stepOffsets(draft).get(last.id)).toEqual({
      seconds: 5400,
      approx: false,
    });
  });

  it("switches the trigger and keeps its condition", () => {
    const where = {
      type: "field" as const,
      path: "severity",
      op: "in" as const,
      value: ["critical"],
    };
    let draft = setTrigger(base(), "any", []);
    expect(triggerMode(draft)).toBe("any");
    draft = {
      ...draft,
      triggers: draft.triggers?.map((t) => ({ ...t, where })),
    };
    draft = setTrigger(draft, "sources", [7]);
    expect(draft.triggers?.[0]).toMatchObject({ sourceIds: [7], where });
    draft = setTrigger(draft, "none", []);
    expect(draft.triggers).toBeUndefined();
    expect(draftIssues(draft)).toEqual([]);
  });

  it("draws an otherwise arm whether or not it has steps", () => {
    const branch = newStep("branch", base());
    let draft = insertStep(base(), ROOT, 1, branch);
    const arms = () => [...buildGraph(draft).arms.values()];
    expect(arms().find((a) => a.kind === "else")).toMatchObject({
      empty: true,
    });
    draft = setElse(draft, branch.id, true);
    expect(arms().find((a) => a.kind === "else")).toMatchObject({
      empty: false,
    });
  });
});
