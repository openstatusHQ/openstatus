import {
  escalationPathDefinitionSchema,
  normalizeEscalationPath,
} from "@openstatus/escalation";
import { describe, expect, it } from "vitest";

import {
  ROOT,
  addCase,
  addHoursWindow,
  removeHoursWindow,
  setHoursTimezone,
  draftIssues,
  insertStep,
  moveStep,
  newStep,
  removeStep,
  setElse,
  setHoursWindow,
  setTrigger,
  TEMPLATES,
  TEMPLATE_IDS,
  slotChannels,
  templateDefinition,
  usesAdvanced,
  stepOffsets,
  triggerMode,
  updateCase,
  updateStep,
} from "./draft";
import { buildGraph } from "./graph";
import { conditionText, issueText, pathSummary, startedBy } from "./text";

const base = () => templateDefinition("once", "Europe/Berlin", [1]);

describe("escalation path templates", () => {
  it.each(TEMPLATE_IDS)("%s starts with no issues", (template) => {
    const draft = templateDefinition(template, "Europe/Berlin", [1]);
    expect(draftIssues(draft)).toEqual([]);
    expect(triggerMode(draft)).toBe("any");
    // what the create mutation parses its input with
    expect(escalationPathDefinitionSchema.safeParse(draft).success).toBe(true);
  });

  it("marks the templates that need the advanced steps", () => {
    const uses = (template: (typeof TEMPLATE_IDS)[number]) =>
      usesAdvanced(templateDefinition(template, "Europe/Berlin", [1]));
    expect(TEMPLATE_IDS.filter(uses)).toEqual(["hours", "severity", "repeat"]);
  });

  it("gives each slot of a template its own channel, and the first to a slot left out", () => {
    const targets = (draft: ReturnType<typeof base>) => {
      const ids: number[] = [];
      const visit = (steps: typeof draft.steps) => {
        for (const s of steps) {
          if (s.type === "notify") {
            for (const t of s.targets) {
              if (t.type === "channel") ids.push(t.notificationId);
            }
          }
          if (s.type === "repeat") visit(s.steps);
          if (s.type === "branch") {
            for (const c of s.cases) visit(c.then);
            visit(s.else ?? []);
          }
        }
      };
      visit(draft.steps);
      return ids;
    };
    for (const template of TEMPLATE_IDS) {
      const slots = TEMPLATES[template].slots.length;
      expect(targets(templateDefinition(template, "UTC", [1, 2]))).toEqual(
        slots === 2 ? [1, 2] : [1],
      );
      expect(targets(templateDefinition(template, "UTC", [1]))).toEqual(
        slots === 2 ? [1, 1] : [1],
      );
    }
  });

  it("starts each slot on a channel of its kind, else on one not taken yet", () => {
    const slack = { id: 1, provider: "slack" as const };
    const email = { id: 2, provider: "email" as const };
    const sms = { id: 3, provider: "sms" as const };
    const ids = (
      template: (typeof TEMPLATE_IDS)[number],
      channels: (typeof slack | typeof email | typeof sms)[],
    ) => slotChannels(template, channels).map((c) => c?.id);
    expect(ids("escalate", [email, sms, slack])).toEqual([2, 3]);
    expect(ids("severity", [email, sms, slack])).toEqual([3, 2]);
    // no loud channel: the second slot still differs from the first
    expect(ids("hours", [slack, email])).toEqual([1, 2]);
    expect(ids("hours", [sms])).toEqual([3, 3]);
    // two of one kind: a slot that fell back does not take the other's pick
    expect(ids("severity", [slack, email])).toEqual([1, 2]);
    expect(ids("escalate", [sms, { ...sms, id: 4 }])).toEqual([3, 4]);
    expect(ids("once", [sms, slack])).toEqual([3]);
    expect(ids("escalate", [])).toEqual([undefined, undefined]);
  });

  it("starts a new notify step on the channels the path already notifies", () => {
    const step = newStep("notify", base());
    expect(step.type === "notify" && step.targets).toEqual([
      { type: "channel", notificationId: 1 },
    ]);
  });

  it("counts a low urgency step as advanced", () => {
    const draft = base();
    const first = draft.steps[0];
    expect(usesAdvanced(draft)).toBe(false);
    expect(
      usesAdvanced(
        updateStep(draft, first?.id ?? "", (s) =>
          s.type === "notify" ? { ...s, urgency: "low" } : s,
        ),
      ),
    ).toBe(true);
  });
});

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
    const step = { ...newStep("notify", base()), targets: [] };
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

describe("escalation path working hours", () => {
  it("only the template that routes by hours starts with them", () => {
    const withHours = TEMPLATE_IDS.filter(
      (t) => templateDefinition(t, "Europe/Berlin", [1]).workingHours,
    );
    expect(withHours).toEqual(["hours"]);
  });

  it("a wait for working hours brings its hours", () => {
    const draft = insertStep(base(), ROOT, 1, newStep("wait_until", base()));
    expect(draft.workingHours?.business?.windows).toEqual([
      {
        days: ["mon", "tue", "wed", "thu", "fri"],
        start: "09:00",
        end: "17:00",
      },
    ]);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("a condition on working hours brings its hours, once", () => {
    const start = insertStep(base(), ROOT, 1, newStep("branch", base()));
    const branch = start.steps[1];
    if (branch?.type !== "branch") throw new Error("no branch");
    const caseId = branch.cases[0]?.id ?? "";
    const during = updateCase(start, branch.id, caseId, {
      type: "working_hours",
      workingHours: "business",
    });
    expect(Object.keys(during.workingHours ?? {})).toEqual(["business"]);
    expect(draftIssues(during)).toEqual([]);
    const edited = setHoursWindow(during, "business", 0, { start: "08:00" });
    const outside = updateCase(edited, branch.id, caseId, {
      type: "not",
      condition: { type: "working_hours", workingHours: "business" },
    });
    // the hours someone set are not put back to the default
    expect(outside.workingHours?.business?.windows[0]?.start).toBe("08:00");
  });

  it("adds a window on the days that have none, and never removes the last", () => {
    const draft = templateDefinition("hours", "Europe/Berlin", [1]);
    const added = addHoursWindow(draft, "business");
    expect(added.workingHours?.business?.windows).toEqual([
      {
        days: ["mon", "tue", "wed", "thu", "fri"],
        start: "09:00",
        end: "17:00",
      },
      { days: ["sat", "sun"], start: "09:00", end: "17:00" },
    ]);
    expect(draftIssues(added)).toEqual([]);
    const removed = removeHoursWindow(added, "business", 0);
    expect(removed.workingHours?.business?.windows).toEqual([
      { days: ["sat", "sun"], start: "09:00", end: "17:00" },
    ]);
    expect(removeHoursWindow(removed, "business", 0)).toBe(removed);
  });

  it("sets the zone on the hours that have their own, else on the path", () => {
    const draft = templateDefinition("hours", "Europe/Berlin", [1]);
    const path = setHoursTimezone(draft, "business", "Asia/Tokyo");
    expect(path.timezone).toBe("Asia/Tokyo");
    expect(path.workingHours?.business?.timezone).toBeUndefined();
    const own = {
      ...draft,
      workingHours: {
        business: {
          ...draft.workingHours?.business,
          timezone: "UTC",
          windows: draft.workingHours?.business?.windows ?? [],
        },
      },
    };
    const next = setHoursTimezone(own, "business", "Asia/Tokyo");
    expect(next.timezone).toBe("Europe/Berlin");
    expect(next.workingHours?.business?.timezone).toBe("Asia/Tokyo");
    expect(draftIssues(next)).toEqual([]);
  });

  it("changes one window and keeps the rest", () => {
    const draft = {
      ...templateDefinition("hours", "Europe/Berlin", [1]),
      workingHours: {
        business: {
          timezone: "America/New_York",
          windows: [
            { days: ["mon" as const], start: "09:00", end: "17:00" },
            { days: ["sat" as const], start: "10:00", end: "14:00" },
          ],
        },
        support: {
          windows: [{ days: ["sun" as const], start: "00:00", end: "12:00" }],
        },
      },
    };
    const next = setHoursWindow(draft, "business", 1, { end: "16:00" });
    expect(next.workingHours?.business).toEqual({
      timezone: "America/New_York",
      windows: [
        { days: ["mon"], start: "09:00", end: "17:00" },
        { days: ["sat"], start: "10:00", end: "16:00" },
      ],
    });
    expect(next.workingHours?.support).toBe(draft.workingHours.support);
  });

  it("drops a change that leaves no day or no time", () => {
    const draft = templateDefinition("hours", "Europe/Berlin", [1]);
    expect(setHoursWindow(draft, "business", 0, { days: [] })).toBe(draft);
    expect(setHoursWindow(draft, "business", 0, { start: "" })).toBe(draft);
    expect(setHoursWindow(draft, "nope", 0, { start: "08:00" })).toBe(draft);
  });

  it("reports hours that start and end at the same time", () => {
    const draft = setHoursWindow(
      templateDefinition("hours", "Europe/Berlin", [1]),
      "business",
      0,
      { end: "09:00" },
    );
    expect(draftIssues(draft).map(issueText)).toContain(
      "A working-hours window starts and ends at the same time.",
    );
  });
});

describe("branch cases", () => {
  const branch = () => {
    const draft = insertStep(base(), ROOT, 0, newStep("branch", base()));
    const step = draft.steps[0];
    if (step.type !== "branch") throw new Error("expected a branch");
    return { draft, id: step.id };
  };
  const cases = (draft: ReturnType<typeof base>) => {
    const step = draft.steps[0];
    if (step.type !== "branch") throw new Error("expected a branch");
    return step.cases;
  };

  it("adds a case with a condition the earlier ones leave open", () => {
    const { draft, id } = branch();
    const added = addCase(addCase(draft, id), id);
    const conditions = cases(added).map((c) => JSON.stringify(c.when));
    expect(new Set(conditions).size).toBe(3);
    expect(draftIssues(added)).toEqual([]);
  });

  it("warns on a case the ones before it already match", () => {
    const { draft, id } = branch();
    const two = addCase(draft, id);
    const [first, second] = cases(two);
    const same = updateCase(two, id, second.id, first.when);
    expect(draftIssues(same)).toMatchObject([
      { code: "case_shadowed", severity: "warning" },
    ]);
  });

  it("warns when every severity is named before", () => {
    const { draft, id } = branch();
    const severity = (value: string[]) =>
      ({ type: "field", path: "severity", op: "in", value }) as const;
    const two = addCase(draft, id);
    const [first, second] = cases(two);
    const wide = updateCase(two, id, first.id, severity(["critical", "major"]));
    expect(
      draftIssues(updateCase(wide, id, second.id, severity(["major"]))),
    ).toMatchObject([{ code: "case_shadowed" }]);
    expect(
      draftIssues(
        updateCase(wide, id, second.id, severity(["major", "minor"])),
      ),
    ).toEqual([]);
  });
});

describe("a path in a list", () => {
  const name = (id: number) => `#${id}`;

  it("says its steps in order, in a few words", () => {
    const draft = templateDefinition("escalate", "Europe/Berlin", [1]);
    expect(pathSummary(draft, name)).toBe("Notify #1 → wait 5m → notify #1");
  });

  it("says where each side of a branch begins", () => {
    const draft = templateDefinition("hours", "Europe/Berlin", [1, 2]);
    expect(pathSummary(draft, name)).toMatch(
      /^If .+: notify #1, else notify #2/,
    );
  });

  it("counts the steps past the first four", () => {
    const draft = templateDefinition("escalate", "Europe/Berlin", [1]);
    const long = { ...draft, steps: [...draft.steps, ...draft.steps] };
    expect(pathSummary(long, name)).toMatch(/→ 2 more$/);
  });

  it("is started by a source it names, or by any", () => {
    const none = {
      name: "none",
      definition: setTrigger(base(), "none", []),
    };
    const any = { name: "any", definition: setTrigger(base(), "any", []) };
    const one = { name: "one", definition: setTrigger(base(), "sources", [7]) };
    const names = (id: number) =>
      startedBy(id, [none, any, one]).map((p) => p.name);
    expect(names(7)).toEqual(["any", "one"]);
    expect(names(8)).toEqual(["any"]);
  });
});
