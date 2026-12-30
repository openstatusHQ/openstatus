import { describe, expect, it } from "vitest";

import type { EscalationPathDefinition } from "../schema";
import { matchEscalationTriggers } from "../triggers";

const baseSignal = {
  sourceId: 12,
  sourceKind: "datadog",
  sourceName: "Datadog Prod",
  dedupKey: "dd-123",
  title: "High 5xx error rate",
  summary: "checkout returning 503",
  severity: "critical",
  sourceUrl: "https://app.datadoghq.com/monitors/123",
  labels: {
    env: "prod",
    service: "checkout",
    source: "provider-label-value",
  },
  triggeredAt: "2026-12-23T10:00:00.000Z",
  now: new Date("2026-12-23T10:00:00.000Z"), // Wed 10:00 UTC
};

const baseSteps: EscalationPathDefinition["steps"] = [
  {
    id: "notify-1",
    type: "notify",
    targets: [{ type: "channel", notificationId: 1 }],
    urgency: "high",
  },
];

describe("matchEscalationTriggers", () => {
  it("returns unmatched with empty evaluations when definition has no triggers", async () => {
    const res = await matchEscalationTriggers(
      { schemaVersion: 1, steps: baseSteps },
      baseSignal,
    );
    expect(res).toEqual({ matched: false, evaluations: [] });
  });

  it("matches sourceIds only, sourceKinds case-insensitively, ANDs both, and supports wildcard", async () => {
    expect(
      await matchEscalationTriggers(
        {
          schemaVersion: 1,
          triggers: [
            { id: "by-id", type: "alert_source", sourceIds: [12, 19] },
          ],
          steps: baseSteps,
        },
        baseSignal,
      ),
    ).toMatchObject({ matched: true, triggerId: "by-id" });

    expect(
      await matchEscalationTriggers(
        {
          schemaVersion: 1,
          triggers: [
            { id: "by-kind", type: "alert_source", sourceKinds: ["DataDog"] },
          ],
          steps: baseSteps,
        },
        baseSignal,
      ),
    ).toMatchObject({ matched: true, triggerId: "by-kind" });

    expect(
      await matchEscalationTriggers(
        {
          schemaVersion: 1,
          triggers: [
            {
              id: "anded-mismatch",
              type: "alert_source",
              sourceIds: [12],
              sourceKinds: ["sentry"],
            },
          ],
          steps: baseSteps,
        },
        baseSignal,
      ),
    ).toMatchObject({
      matched: false,
      evaluations: [
        {
          triggerId: "anded-mismatch",
          matched: false,
          reason: "source_kind_mismatch",
        },
      ],
    });

    expect(
      await matchEscalationTriggers(
        {
          schemaVersion: 1,
          triggers: [
            {
              id: "id-mismatch",
              type: "alert_source",
              sourceIds: [99],
              sourceKinds: ["datadog"],
            },
          ],
          steps: baseSteps,
        },
        baseSignal,
      ),
    ).toMatchObject({
      matched: false,
      evaluations: [
        {
          triggerId: "id-mismatch",
          matched: false,
          reason: "source_id_mismatch",
        },
      ],
    });

    expect(
      await matchEscalationTriggers(
        {
          schemaVersion: 1,
          triggers: [{ id: "wildcard", type: "alert_source" }],
          steps: baseSteps,
        },
        baseSignal,
      ),
    ).toMatchObject({ matched: true, triggerId: "wildcard" });
  });

  it("evaluates where conditions (severity, attributes.*, working_hours) and returns first match wins", async () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      timezone: "UTC",
      workingHours: {
        biz: {
          windows: [
            {
              days: ["mon", "tue", "wed", "thu", "fri"],
              start: "09:00",
              end: "17:00",
            },
          ],
        },
      },
      triggers: [
        {
          id: "staging-only",
          type: "alert_source",
          sourceKinds: ["datadog"],
          where: {
            type: "field",
            path: "attributes.env",
            op: "eq",
            value: "staging",
          },
        },
        {
          id: "dd-critical-biz",
          type: "alert_source",
          label: "Datadog critical biz hours",
          sourceKinds: ["datadog"],
          where: {
            type: "all",
            conditions: [
              { type: "field", path: "severity", op: "eq", value: "critical" },
              {
                type: "field",
                path: "attributes.env",
                op: "eq",
                value: "prod",
              },
              { type: "working_hours", workingHours: "biz" },
            ],
          },
        },
        {
          id: "fallback-all",
          type: "alert_source",
        },
      ],
      steps: baseSteps,
    };

    const res = await matchEscalationTriggers(def, baseSignal);
    expect(res.matched).toBe(true);
    if (res.matched) {
      expect(res.triggerId).toBe("dd-critical-biz");
      expect(res.triggerLabel).toBe("Datadog critical biz hours");
      expect(res.evaluations).toHaveLength(2);
      expect(res.evaluations[0]?.matched).toBe(false);
      expect(res.evaluations[1]?.matched).toBe(true);
    }

    const afterHours = await matchEscalationTriggers(def, {
      ...baseSignal,
      now: new Date("2026-12-23T22:00:00.000Z"),
    });
    expect(afterHours).toMatchObject({
      matched: true,
      triggerId: "fallback-all",
    });
  });

  it("keeps source.* separate from attributes.* including a colliding attributes.source label", async () => {
    const res = await matchEscalationTriggers(
      {
        schemaVersion: 1,
        triggers: [
          {
            id: "check-source-root",
            type: "alert_source",
            where: {
              type: "all",
              conditions: [
                {
                  type: "field",
                  path: "source.kind",
                  op: "eq",
                  value: "datadog",
                },
                { type: "field", path: "source.id", op: "eq", value: 12 },
                {
                  type: "field",
                  path: "source.triggerId",
                  op: "eq",
                  value: "check-source-root",
                },
                {
                  type: "field",
                  path: "attributes.source",
                  op: "eq",
                  value: "provider-label-value",
                },
              ],
            },
          },
        ],
        steps: baseSteps,
      },
      baseSignal,
    );
    expect(res).toMatchObject({
      matched: true,
      triggerId: "check-source-root",
    });
  });
});
