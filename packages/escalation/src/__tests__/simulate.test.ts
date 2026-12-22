import { describe, expect, it } from "vitest";

import type { EscalationPathDefinition } from "../schema";
import { simulateEscalationPath } from "../simulate";

describe("simulateEscalationPath", () => {
  const path: EscalationPathDefinition = {
    schemaVersion: 1,
    steps: [
      {
        id: "repeat-1",
        type: "repeat",
        maxIterations: 3,
        stopWhen: { type: "field", path: "severity", op: "eq", value: "minor" },
        steps: [
          {
            id: "notify-rep",
            type: "notify",
            targets: [{ type: "channel", notificationId: 1 }],
            urgency: "high",
            message: "[{{severity}}] #{{loop.iteration}} t={{elapsedSeconds}}s",
          },
          { id: "wait-rep", type: "wait", duration: "5m" },
        ],
      },
      {
        id: "notify-final",
        type: "notify",
        targets: [{ type: "channel", notificationId: 2 }],
        urgency: "low",
      },
    ],
  };

  it("advances virtual clock with zero elapsedSeconds drift and applies liveStateChanges", async () => {
    const result = await simulateEscalationPath(path, {
      trigger: {
        title: "Queue lag",
        severity: "critical",
        attributes: { env: "prod" },
        triggeredAt: "2026-03-02T09:00:00.000Z",
      },
      startAt: "2026-03-02T09:00:00.000Z",
      liveStateChanges: [
        { atSeconds: 300, severity: "major" },
        { atSeconds: 600, severity: "minor" },
      ],
    });

    expect(result.outcome).toBe("completed");
    expect(result.notifications).toHaveLength(3);
    expect(result.notifications[0]?.renderedMessage).toBe("[critical] #1 t=0s");
    expect(result.notifications[1]?.renderedMessage).toBe("[major] #2 t=300s");
    expect(result.notifications[2]?.nodeId).toBe("notify-final");
    expect(result.totalVirtualSeconds).toBe(600);
  });

  it("halts immediately on acknowledgeAtSeconds and supports subsequent resolveAtSeconds", async () => {
    const result = await simulateEscalationPath(path, {
      trigger: {
        title: "Queue lag",
        severity: "critical",
        attributes: {},
        triggeredAt: "2026-03-02T09:00:00.000Z",
      },
      startAt: "2026-03-02T09:00:00.000Z",
      acknowledgeAtSeconds: 120,
      resolveAtSeconds: 450,
    });

    expect(result.outcome).toBe("resolved");
    expect(result.acknowledgedAtSeconds).toBe(120);
    expect(result.resolvedAtSeconds).toBe(450);
    expect(result.notifications).toHaveLength(1);
    expect(result.totalVirtualSeconds).toBe(450);
  });

  it("supports mock scheduleResponses", async () => {
    const schedPath: EscalationPathDefinition = {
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
              then: [
                {
                  id: "paged",
                  type: "notify",
                  targets: [{ type: "channel", notificationId: 1 }],
                  urgency: "high",
                },
              ],
            },
          ],
          else: [{ type: "end", reason: "No on-call" }],
        },
      ],
    };

    const result = await simulateEscalationPath(schedPath, {
      trigger: {
        title: "Test",
        severity: "major",
        attributes: {},
        triggeredAt: "2026-03-02T09:00:00.000Z",
      },
      startAt: "2026-03-02T09:00:00.000Z",
      scheduleResponses: {
        7: { onCallUserIds: [11], hasOverride: false },
      },
    });
    expect(result.outcome).toBe("completed");
    expect(result.notifications.map((n) => n.nodeId)).toEqual(["paged"]);
  });

  it("discards queued notifications when a tick fails", async () => {
    const manySteps = Array.from({ length: 105 }, (_, i) => ({
      id: `n-${i}`,
      type: "notify" as const,
      targets: [{ type: "channel" as const, notificationId: 1 }],
      urgency: "low" as const,
    }));
    const result = await simulateEscalationPath(
      { schemaVersion: 1, steps: manySteps },
      {
        trigger: {
          title: "Overflow",
          severity: "critical",
          attributes: {},
          triggeredAt: "2026-03-02T09:00:00.000Z",
        },
        startAt: "2026-03-02T09:00:00.000Z",
      },
    );
    expect(result.outcome).toBe("failed");
    expect(result.notifications).toHaveLength(0);
    expect(result.trace.at(-1)?.type).toBe("failed");
  });
});
