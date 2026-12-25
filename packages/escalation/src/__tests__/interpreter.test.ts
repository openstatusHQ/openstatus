import { describe, expect, it } from "vitest";

import { createInitialState } from "../cursor";
import { ScheduleResolutionError } from "../errors";
import { advanceRun } from "../interpreter";
import { normalizeEscalationPath } from "../normalize";
import type { EscalationPathDefinition, EvaluationContext } from "../schema";

const makeEvalCtx = (
  overrides: Partial<EvaluationContext> = {},
): EvaluationContext => ({
  trigger: {
    title: "API latency spike",
    summary: "p99 > 2s",
    severity: "critical",
    attributes: { "k8s.cluster.name": "prod-eu" },
    triggeredAt: "2026-03-02T09:00:00.000Z",
  },
  liveState: {
    severity: "critical",
    liveAttributes: {},
  },
  runStartedAt: "2026-03-02T09:00:00.000Z",
  now: new Date("2026-03-02T09:00:00.000Z"), // Mon 10:00 CET
  ...overrides,
});

describe("advanceRun", () => {
  it("emits notify intent with title override and default message, then pauses on wait", async () => {
    const def = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "notify-1",
          type: "notify",
          label: "Primary page",
          targets: [{ type: "channel", notificationId: 10 }],
          urgency: "high",
          title: "[L1] {{title}}",
        },
        {
          id: "notify-2",
          type: "notify",
          targets: [{ type: "channel", notificationId: 20 }],
          urgency: "low",
          message: "Cluster {{attributes.k8s.cluster.name}}",
        },
        { id: "wait-1", type: "wait", duration: "5m" },
        { id: "end-1", type: "end", reason: "Done" },
      ],
    });

    const initial = createInitialState();
    const res1 = await advanceRun(def, initial, makeEvalCtx());

    // Original state must not be mutated
    expect(initial.frames).toEqual([{ kind: "root", nextIndex: 0 }]);

    expect(res1.outcome).toBe("waiting");
    if (res1.outcome === "waiting") {
      expect(res1.waitNodeId).toBe("wait-1");
      expect(res1.waitSeconds).toBe(300);
      expect(res1.intents).toHaveLength(2);
      expect(res1.intents[0]).toEqual({
        nodeId: "notify-1",
        stepLabel: "Primary page",
        targets: [{ type: "channel", notificationId: 10 }],
        urgency: "high",
        renderedTitle: "[L1] API latency spike",
        renderedMessage: "[critical] API latency spike",
      });
      expect(res1.intents[1]?.renderedTitle).toBe("API latency spike");
      expect(res1.intents[1]?.renderedMessage).toBe("Cluster prod-eu");

      const res2 = await advanceRun(
        def,
        res1.nextState,
        makeEvalCtx({ now: new Date("2026-03-02T09:05:00.000Z") }),
      );
      expect(res2.outcome).toBe("completed");
      if (res2.outcome === "completed") {
        expect(res2.reason).toBe("Done");
      }
    }
  });

  it("evaluates branches, advances parent nextIndex before pushing, and runs else when unmatched", async () => {
    const def = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "branch-1",
          type: "branch",
          cases: [
            {
              id: "is-minor",
              when: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "minor",
              },
              then: [
                {
                  id: "notify-minor",
                  type: "notify",
                  targets: [{ type: "channel", notificationId: 1 }],
                  urgency: "low",
                },
              ],
            },
          ],
          else: [
            {
              id: "notify-else",
              type: "notify",
              targets: [{ type: "channel", notificationId: 2 }],
              urgency: "high",
            },
          ],
        },
        {
          id: "notify-after",
          type: "notify",
          targets: [{ type: "channel", notificationId: 3 }],
          urgency: "low",
        },
      ],
    });

    const res = await advanceRun(def, createInitialState(), makeEvalCtx());
    expect(res.outcome).toBe("completed");
    if (res.outcome === "completed") {
      expect(res.reason).toBe("Escalation path exhausted");
      expect(res.intents.map((i) => i.nodeId)).toEqual([
        "notify-else",
        "notify-after",
      ]);
    }
  });

  it("executes repeat with 1-based loop context, entry stopWhen short-circuit, and mid-loop stopWhen", async () => {
    const def = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "rep-1",
          type: "repeat",
          maxIterations: 3,
          stopWhen: {
            type: "field",
            path: "severity",
            op: "eq",
            value: "minor",
          },
          steps: [
            {
              id: "notify-rep",
              type: "notify",
              targets: [{ type: "channel", notificationId: 1 }],
              urgency: "high",
              message: "#{{loop.iteration}}/{{loop.maxIterations}}",
            },
            { id: "wait-rep", type: "wait", duration: "10m" },
          ],
        },
      ],
    });

    // Entry stopWhen short-circuit before iteration 1
    const skipped = await advanceRun(
      def,
      createInitialState(),
      makeEvalCtx({ liveState: { severity: "minor", liveAttributes: {} } }),
    );
    expect(skipped.outcome).toBe("completed");
    expect(skipped.intents).toHaveLength(0);

    // Iteration 1 runs
    const t1 = await advanceRun(def, createInitialState(), makeEvalCtx());
    expect(t1.outcome).toBe("waiting");
    expect(t1.intents[0]?.renderedMessage).toBe("#1/3");

    // Iteration 2 runs
    const t2 = await advanceRun(def, t1.nextState, makeEvalCtx());
    expect(t2.outcome).toBe("waiting");
    expect(t2.intents[0]?.renderedMessage).toBe("#2/3");

    // Downgraded to minor before iteration 3 -> stops without emitting #3/3
    const t3 = await advanceRun(
      def,
      t2.nextState,
      makeEvalCtx({ liveState: { severity: "minor", liveAttributes: {} } }),
    );
    expect(t3.outcome).toBe("completed");
    expect(t3.intents).toHaveLength(0);
  });

  it("handles wait_until in-window continue, Math.ceil sub-second wait, and maxWait expiry continue", async () => {
    const def = normalizeEscalationPath({
      schemaVersion: 1,
      timezone: "UTC",
      workingHours: {
        biz: {
          windows: [
            {
              days: ["mon", "tue", "wed", "thu", "fri"],
              start: "09:00",
              end: "18:00",
            },
          ],
        },
      },
      steps: [
        {
          id: "wu-1",
          type: "wait_until",
          workingHours: "biz",
          maxWait: "1h",
        },
        {
          id: "after-wu",
          type: "notify",
          targets: [{ type: "channel", notificationId: 9 }],
          urgency: "low",
        },
      ],
    });

    // Already inside window (Mon 10:00Z) -> continues immediately
    const inWin = await advanceRun(
      def,
      createInitialState(),
      makeEvalCtx({ now: new Date("2026-03-02T10:00:00.000Z") }),
    );
    expect(inWin.outcome).toBe("completed");
    expect(inWin.intents.map((i) => i.nodeId)).toEqual(["after-wu"]);

    // 800ms before window -> ceil to 1s
    const subSec = await advanceRun(
      def,
      createInitialState(),
      makeEvalCtx({ now: new Date("2026-03-02T08:59:59.200Z") }),
    );
    expect(subSec.outcome).toBe("waiting");
    if (subSec.outcome === "waiting") {
      expect(subSec.waitSeconds).toBe(1);
    }

    // Saturday noon -> capped at maxWait 1h (3600s), and next tick continues even though still outside window
    const capped = await advanceRun(
      def,
      createInitialState(),
      makeEvalCtx({ now: new Date("2026-03-07T12:00:00.000Z") }),
    );
    expect(capped.outcome).toBe("waiting");
    if (capped.outcome === "waiting") {
      expect(capped.waitSeconds).toBe(3600);
      const afterCap = await advanceRun(
        def,
        capped.nextState,
        makeEvalCtx({ now: new Date("2026-03-07T13:00:00.000Z") }),
      );
      expect(afterCap.outcome).toBe("completed");
      expect(afterCap.intents.map((i) => i.nodeId)).toEqual(["after-wu"]);
    }
  });

  it("returns failed with preserved trace on corrupted cursor or maxTransitionsPerTick", async () => {
    const def = normalizeEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          id: "n1",
          type: "notify",
          targets: [{ type: "channel", notificationId: 1 }],
          urgency: "low",
        },
        {
          id: "n2",
          type: "notify",
          targets: [{ type: "channel", notificationId: 2 }],
          urgency: "low",
        },
        {
          id: "n3",
          type: "notify",
          targets: [{ type: "channel", notificationId: 3 }],
          urgency: "low",
        },
      ],
    });

    const tooMany = await advanceRun(
      def,
      createInitialState(),
      makeEvalCtx(),
      {},
      {
        maxTransitionsPerTick: 2,
      },
    );
    expect(tooMany.outcome).toBe("failed");
    if (tooMany.outcome === "failed") {
      expect(tooMany.error).toContain("max transitions");
      expect(tooMany.trace.some((t) => t.type === "notify_queued")).toBe(true);
      expect(tooMany.trace.at(-1)?.type).toBe("failed");
    }

    const corrupted = await advanceRun(
      def,
      {
        frames: [
          {
            kind: "repeat",
            ownerStepId: "does-not-exist",
            iteration: 0,
            nextIndex: 0,
          },
        ],
        totalStepsExecuted: 0,
      },
      makeEvalCtx(),
    );
    expect(corrupted.outcome).toBe("failed");
    if (corrupted.outcome === "failed") {
      expect(corrupted.error).toContain("does-not-exist");
      expect(corrupted.trace.at(-1)?.type).toBe("failed");
    }
  });

  it("re-throws ScheduleResolutionError so the outbox retries", async () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        {
          type: "branch",
          cases: [
            {
              when: {
                type: "schedule",
                scheduleId: 7,
                predicate: "has_oncall",
              },
              then: [{ type: "end" }],
            },
          ],
        },
      ],
    };

    await expect(
      advanceRun(
        normalizeEscalationPath(def),
        createInitialState(),
        makeEvalCtx(),
        {
          scheduleResolver: {
            async resolveSchedule() {
              throw new Error("boom");
            },
          },
        },
      ),
    ).rejects.toBeInstanceOf(ScheduleResolutionError);
  });
});
