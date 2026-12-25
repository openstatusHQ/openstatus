import { describe, expect, it } from "vitest";

import {
  buildEvaluationRoot,
  evaluateCondition,
  stubScheduleResolver,
} from "../conditions";
import { ScheduleResolutionError } from "../errors";
import type { EscalationPathDefinition, EvaluationContext } from "../schema";

const baseDefinition: Pick<
  EscalationPathDefinition,
  "timezone" | "workingHours"
> = {
  timezone: "Europe/Paris",
  workingHours: {
    "eu-biz": {
      windows: [
        {
          days: ["mon", "tue", "wed", "thu", "fri"],
          start: "09:00",
          end: "18:00",
        },
      ],
    },
    overnight: {
      timezone: "Europe/Paris",
      windows: [{ days: ["sat"], start: "22:00", end: "06:00" }],
    },
  },
};

const makeCtx = (
  overrides: Partial<EvaluationContext> = {},
): EvaluationContext => ({
  trigger: {
    title: "Checkout 5xx spike",
    summary: "Error rate > 5%",
    severity: "major",
    attributes: {
      env: "prod",
      "k8s.cluster.name": "eu-west-1",
      tags: ["Payments", "Core"],
    },
    triggeredAt: "2026-03-02T09:00:00.000Z",
  },
  liveState: {
    severity: "critical",
    liveAttributes: {
      env: "staging",
      owner: "team-a",
    },
  },
  runStartedAt: "2026-03-02T09:00:00.000Z",
  now: new Date("2026-03-02T09:05:30.000Z"), // Mon 10:05:30 CET
  ...overrides,
});

describe("buildEvaluationRoot", () => {
  it("overlays liveState over trigger while preserving immutable trigger.* snapshot", () => {
    const root = buildEvaluationRoot(makeCtx(), {
      iteration: 2,
      maxIterations: 3,
    });
    expect(root.severity).toBe("critical");
    expect(root.elapsedSeconds).toBe(330);
    expect((root.attributes as Record<string, unknown>).env).toBe("staging");
    expect((root.attributes as Record<string, unknown>).owner).toBe("team-a");
    expect(
      (root.attributes as Record<string, unknown>)["k8s.cluster.name"],
    ).toBe("eu-west-1");
    expect((root.trigger as Record<string, unknown>).severity).toBe("major");
    expect(
      (
        (root.trigger as Record<string, unknown>).attributes as Record<
          string,
          unknown
        >
      ).env,
    ).toBe("prod");
    expect(root.loop).toEqual({ iteration: 2, maxIterations: 3 });
  });
});

describe("evaluateCondition", () => {
  it("evaluates working_hours with root timezone inheritance and DST overnight windows", async () => {
    const inside = await evaluateCondition(
      { type: "working_hours", workingHours: "eu-biz" },
      makeCtx(),
      { definition: baseDefinition },
    );
    expect(inside.matched).toBe(true);

    const dstOvernight = await evaluateCondition(
      { type: "working_hours", workingHours: "overnight" },
      makeCtx({ now: new Date("2026-03-29T03:30:00.000Z") }), // Sun 05:30 CEST
      { definition: baseDefinition },
    );
    expect(dstOvernight.matched).toBe(true);
  });

  it("evaluates field operators including missing-field false semantics vs not(eq)", async () => {
    const opts = { definition: baseDefinition };
    const ctx = makeCtx();

    // Missing field: exists -> false, not_exists -> true
    expect(
      (
        await evaluateCondition(
          { type: "field", path: "attributes.missing", op: "exists" },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(false);
    expect(
      (
        await evaluateCondition(
          { type: "field", path: "attributes.missing", op: "not_exists" },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);

    // Missing field: not_eq / not_in / not_contains MUST return false!
    for (const cond of [
      {
        type: "field" as const,
        path: "attributes.missing",
        op: "not_eq" as const,
        value: "prod",
      },
      {
        type: "field" as const,
        path: "attributes.missing",
        op: "not_in" as const,
        value: ["prod"],
      },
      {
        type: "field" as const,
        path: "attributes.missing",
        op: "not_contains" as const,
        value: "prod",
      },
    ]) {
      expect((await evaluateCondition(cond, ctx, opts)).matched).toBe(false);
    }

    // Unlike not_eq, not(eq) on a missing field returns true!
    expect(
      (
        await evaluateCondition(
          {
            type: "not",
            condition: {
              type: "field",
              path: "attributes.missing",
              op: "eq",
              value: "prod",
            },
          },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);

    // Effective live state vs trigger.* snapshot + flat dotted key
    expect(
      (
        await evaluateCondition(
          { type: "field", path: "severity", op: "eq", value: "critical" },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);
    expect(
      (
        await evaluateCondition(
          { type: "field", path: "trigger.severity", op: "eq", value: "major" },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);
    expect(
      (
        await evaluateCondition(
          {
            type: "field",
            path: "attributes.k8s.cluster.name",
            op: "starts_with",
            value: "EU-",
            caseInsensitive: true,
          },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);

    // contains on array vs string with caseInsensitive
    expect(
      (
        await evaluateCondition(
          {
            type: "field",
            path: "attributes.tags",
            op: "contains",
            value: "payments",
            caseInsensitive: true,
          },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);
    expect(
      (
        await evaluateCondition(
          {
            type: "field",
            path: "title",
            op: "ends_with",
            value: "SPIKE",
            caseInsensitive: true,
          },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);
    expect(
      (
        await evaluateCondition(
          { type: "field", path: "elapsedSeconds", op: "gte", value: 330 },
          ctx,
          opts,
        )
      ).matched,
    ).toBe(true);
  });

  it("short-circuits all and any combinators", async () => {
    let called = false;
    const result = await evaluateCondition(
      {
        type: "all",
        conditions: [
          { type: "field", path: "severity", op: "eq", value: "info" },
          { type: "schedule", scheduleId: 1, predicate: "has_oncall" },
        ],
      },
      makeCtx(),
      {
        definition: baseDefinition,
        scheduleResolver: {
          async resolveSchedule() {
            called = true;
            return { onCallUserIds: [1], hasOverride: false };
          },
        },
      },
    );
    expect(result.matched).toBe(false);
    expect(called).toBe(false);
  });

  it("delegates schedule predicates and wraps resolver failures in ScheduleResolutionError", async () => {
    const stub = await evaluateCondition(
      { type: "schedule", scheduleId: 7, predicate: "has_oncall" },
      makeCtx(),
      { definition: baseDefinition, scheduleResolver: stubScheduleResolver },
    );
    expect(stub.matched).toBe(false);
    expect(stub.summary).toContain("stubbed");

    const active = await evaluateCondition(
      { type: "schedule", scheduleId: 7, predicate: "has_override" },
      makeCtx(),
      {
        definition: baseDefinition,
        scheduleResolver: {
          async resolveSchedule() {
            return { onCallUserIds: [12], hasOverride: true };
          },
        },
      },
    );
    expect(active.matched).toBe(true);

    await expect(
      evaluateCondition(
        { type: "schedule", scheduleId: 9, predicate: "has_oncall" },
        makeCtx(),
        {
          definition: baseDefinition,
          scheduleResolver: {
            async resolveSchedule() {
              throw new Error("db timeout");
            },
          },
        },
      ),
    ).rejects.toBeInstanceOf(ScheduleResolutionError);
  });
});
