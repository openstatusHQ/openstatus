import { describe, expect, it } from "vitest";

import { describeEscalationPath, explainRunTrace, toGraph } from "../describe";
import type { EscalationPathDefinition } from "../schema";

const samplePath: EscalationPathDefinition = {
  schemaVersion: 1,
  timezone: "Europe/Paris",
  workingHours: {
    "eu-biz": {
      windows: [
        { days: ["mon", "tue", "wed", "thu"], start: "09:00", end: "18:00" },
        { days: ["fri"], start: "09:00", end: "16:00" },
      ],
    },
  },
  steps: [
    {
      id: "notify-primary",
      type: "notify",
      label: "Notify primary channel",
      targets: [{ type: "channel", notificationId: 101 }],
      urgency: "high",
      message: "[{{severity}}] {{title}}",
    },
    { type: "wait", duration: "5m" },
    {
      id: "check-env",
      type: "branch",
      cases: [
        {
          label: "Non-staging prod check",
          when: {
            type: "all",
            conditions: [
              { type: "working_hours", workingHours: "eu-biz" },
              {
                type: "field",
                path: "attributes.env",
                op: "not_eq",
                value: "staging",
              },
              {
                type: "schedule",
                scheduleId: 7,
                predicate: "has_oncall",
              },
            ],
          },
          then: [
            {
              type: "repeat",
              maxIterations: 2,
              stopWhen: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "minor",
              },
              steps: [
                {
                  type: "notify",
                  targets: [{ type: "user", userId: 42 }],
                  urgency: "high",
                },
                { type: "wait", duration: "10m" },
              ],
            },
          ],
        },
      ],
      else: [
        {
          id: "wait-next-biz",
          type: "wait_until",
          workingHours: "eu-biz",
          maxWait: "3d",
        },
        { type: "end", reason: "Escalated after hours" },
      ],
    },
  ],
};

describe("describeEscalationPath", () => {
  it("renders readable Markdown with normalized IDs, duration seconds, unambiguous not_eq, maxWait note, and v1 stub notes", () => {
    const md = describeEscalationPath(samplePath, {
      title: "High-urgency incident",
      channels: { 101: { name: "#ops-primary", provider: "slack" } },
      schedules: { 7: { name: "Primary" } },
      users: { 42: { name: "Alice" } },
    });

    expect(md).toContain("# High-urgency incident");
    expect(md).toContain("Default timezone: `Europe/Paris`");
    expect(md).toContain("`eu-biz`:");
    expect(md).toContain("#ops-primary (slack, #101)");
    expect(md).toContain("Wait 5m (300s)");
    expect(md).toContain("`wait-1`");
    expect(md).toContain('`attributes.env` exists and != `"staging"`');
    expect(md).toContain("Primary");
    expect(md).toContain("stubbed in v1");
    expect(md).toContain("max 3d / 259,200s, then continues");
    expect(md).toContain("Escalated after hours");
  });

  it("renders cleanly without optional labels", () => {
    const md = describeEscalationPath(samplePath);
    expect(md).toContain("channel #101");
    expect(md).toContain("schedule #7");
    expect(md).toContain("user #42 (push)");
  });

  it("renders user labels and methods, marking user targets deferred in v1", () => {
    const md = describeEscalationPath(
      {
        schemaVersion: 1,
        timezone: "UTC",
        steps: [
          {
            type: "notify",
            targets: [
              { type: "user", userId: 42 },
              { type: "user", userId: 43, method: "email" },
            ],
            urgency: "high",
          },
          { type: "end" },
        ],
      },
      { users: { 42: { name: "Alex" }, 43: { name: "Sam" } } },
    );

    expect(md).toContain("**Alex** (#42) (push) *(deferred in v1)*");
    expect(md).toContain("**Sam** (#43) (email) *(deferred in v1)*");
  });

  it("includes duration and raw seconds even when a wait step has a label", () => {
    const md = describeEscalationPath({
      schemaVersion: 1,
      steps: [{ type: "wait", label: "Cool down", duration: "5m" }],
    });
    expect(md).toContain("**Cool down** — Wait 5m (300s)");
  });
});

describe("explainRunTrace", () => {
  it("renders chronological run events into concise Markdown", () => {
    const md = explainRunTrace([
      {
        type: "triggered",
        nodeId: null,
        summary: "Run triggered (critical)",
        createdAt: "2026-03-02T09:00:00.000Z",
      },
      {
        type: "notify_queued",
        nodeId: "notify-primary",
        summary: "Queued 1 notification(s)",
        createdAt: "2026-03-02T09:00:00.000Z",
      },
      {
        type: "acknowledged",
        nodeId: null,
        summary: "Acknowledged by user #1",
        createdAt: "2026-03-02T09:02:00.000Z",
      },
    ]);

    expect(md).toContain("2026-03-02T09:00:00.000Z");
    expect(md).toContain("notify-primary");
    expect(md).toContain("acknowledged");
    expect(md).toContain("Acknowledged by user #1");
  });
});

describe("toGraph", () => {
  it("returns deterministic nodes and edges without layout coordinates", () => {
    const g1 = toGraph(samplePath);
    const g2 = toGraph(samplePath);
    expect(g1).toEqual(g2);
    expect(g1.nodes.some((n) => n.id === "notify-primary")).toBe(true);
    expect(g1.nodes.some((n) => n.id === "check-env")).toBe(true);
    expect(
      g1.edges.some((e) => e.from === "notify-primary" && e.to === "wait-1"),
    ).toBe(true);
    expect(
      g1.edges.some((e) => e.from === "check-env" && e.edgeLabel === "else"),
    ).toBe(true);
  });

  it("renders a Triggers section with alert source labels when triggers exist", () => {
    const md = describeEscalationPath(
      {
        ...samplePath,
        triggers: [
          {
            id: "dd-crit",
            type: "alert_source",
            label: "Datadog critical",
            sourceIds: [12],
            sourceKinds: ["datadog"],
            where: {
              type: "field",
              path: "severity",
              op: "eq",
              value: "critical",
            },
          },
        ],
      },
      {
        title: "Triggered path",
        alertSources: { 12: { name: "DD Prod", kind: "datadog" } },
      },
    );

    expect(md).toContain("## Triggers");
    expect(md).toContain("Datadog critical");
    expect(md).toContain("DD Prod (datadog, #12)");
    expect(md).toContain("kinds: `datadog`");
    expect(md).toContain('`severity` == `"critical"`');
  });
});
