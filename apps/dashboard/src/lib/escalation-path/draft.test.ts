import { normalizeEscalationPath } from "@openstatus/escalation";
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
import { conditionText, issueText } from "./text";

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

describe("escalation path edge cases", () => {
  const branchWith = (caseId: string, otherwise?: []) =>
    normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "b",
          type: "branch",
          cases: [
            {
              id: caseId,
              when: {
                type: "field",
                path: "severity",
                op: "in",
                value: ["critical"],
              },
              // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
              then: [
                {
                  id: "n1",
                  type: "notify",
                  urgency: "high",
                  targets: [{ type: "channel", notificationId: 1 }],
                },
              ],
            },
          ],
          ...(otherwise
            ? { else: otherwise }
            : {
                else: [
                  {
                    id: "n2",
                    type: "notify",
                    urgency: "low",
                    targets: [{ type: "channel", notificationId: 1 }],
                  },
                ],
              }),
        },
      ],
    });

  it("keeps a case named else apart from the otherwise list", () => {
    const draft = branchWith("else");
    const at = buildGraph(draft).steps.get("n1")?.at;
    const next = at && insertStep(draft, at.ref, 1, newStep("end", draft));
    const branch = next?.steps[0];
    expect(branch?.type === "branch" && branch.cases[0]?.then.length).toBe(2);
    expect(branch?.type === "branch" && branch.else?.length).toBe(1);
  });

  it("draws an empty otherwise list as carry on", () => {
    const graph = buildGraph(branchWith("c", []));
    expect(graph.arms.get("b:else")).toMatchObject({ empty: true });
    expect(graph.edges.every((e) => e.source && e.target)).toBe(true);
  });

  it("does not let a step named trigger shadow the trigger node", () => {
    const draft = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [{ id: "trigger", type: "wait", duration: "5m" }],
    });
    const ids = buildGraph(draft).nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws no loop back from a round that ends the run", () => {
    const draft = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "r",
          type: "repeat",
          maxIterations: 2,
          steps: [
            { id: "w", type: "wait", duration: "5m" },
            { id: "e", type: "end" },
          ],
        },
      ],
    });
    expect(buildGraph(draft).edges.some((e) => e.id === "r>loop")).toBe(false);
  });

  it("keeps the grouping of nested conditions readable", () => {
    const sev = (value: string) => ({
      type: "field" as const,
      path: "severity",
      op: "in" as const,
      value: [value],
    });
    expect(
      conditionText({
        type: "all",
        conditions: [
          { type: "any", conditions: [sev("critical"), sev("major")] },
          sev("minor"),
        ],
      }),
    ).toBe("(severity is critical or severity is major) and severity is minor");
  });
});

describe("the end of a nested list", () => {
  it("has its own place to add a step, apart from the one after the branch", () => {
    const branch = newStep("branch", base());
    let draft = insertStep(base(), ROOT, 1, branch);
    draft = setElse(draft, branch.id, true);
    draft = insertStep(draft, ROOT, 2, newStep("wait", draft));
    const tails = buildGraph(draft).nodes.filter((n) => n.type === "tail");
    expect(tails).toHaveLength(2);

    const elseTail = tails.find((n) => n.id.endsWith(":else"));
    // safe because buildGraph gives every "tail" node this data
    const at = elseTail?.data.at as { ref: typeof ROOT; index: number };
    const next = insertStep(draft, at.ref, at.index, newStep("end", draft));
    const edited = next.steps[1];
    expect(
      edited?.type === "branch" && edited.else?.map((s) => s.type),
    ).toEqual(["notify", "end"]);
    expect(next.steps).toHaveLength(3);
  });

  it("is where a repeat loops back from, and is left out after an end", () => {
    const repeat = newStep("repeat", base());
    let draft = insertStep(base(), ROOT, 1, repeat);
    const loop = () =>
      buildGraph(draft).edges.find((e) => e.id === `${repeat.id}>loop`);
    expect(loop()?.source).toBe(`::tail:${repeat.id}:steps`);

    draft = insertStep(
      draft,
      { parent: repeat.id, slot: "steps" },
      2,
      newStep("end", draft),
    );
    expect(loop()).toBeUndefined();
    expect(buildGraph(draft).nodes.some((n) => n.type === "tail")).toBe(false);
  });

  it("draws no way on from a round with an end in the middle", () => {
    const repeat = newStep("repeat", base());
    let draft = insertStep(base(), ROOT, 1, repeat);
    draft = insertStep(
      draft,
      { parent: repeat.id, slot: "steps" },
      0,
      newStep("end", draft),
    );
    const graph = buildGraph(draft);
    expect(graph.edges.some((e) => e.id === `${repeat.id}>loop`)).toBe(false);
    expect(graph.nodes.some((n) => n.type === "tail")).toBe(false);
  });
});
