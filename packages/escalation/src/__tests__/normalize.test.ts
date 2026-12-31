import { describe, expect, it } from "vitest";

import { normalizeEscalationPath } from "../normalize";
import {
  type EscalationPathDefinition,
  escalationPathDefinitionSchema,
  escalationPathJsonSchema,
  extractAlertSourceIds,
  extractChannelNotificationIds,
  extractUserIds,
  hasAlertSourceTriggers,
} from "../schema";

describe("escalationPathDefinitionSchema & JSON Schema", () => {
  it("accepts push and deferred user methods in the JSON Schema contract", () => {
    const definition: EscalationPathDefinition = {
      schemaVersion: 1,
      timezone: "UTC",
      steps: [
        {
          type: "notify",
          targets: [
            { type: "user", userId: 1 },
            { type: "user", userId: 2, method: "push" },
            { type: "user", userId: 3, method: "email" },
            { type: "user", userId: 4, method: "sms" },
            { type: "user", userId: 5, method: "slack_dm" },
          ],
          urgency: "high",
        },
        { type: "end" },
      ],
    };

    expect(escalationPathDefinitionSchema.safeParse(definition).success).toBe(
      true,
    );
    const jsonSchema = JSON.stringify(escalationPathJsonSchema);
    expect(jsonSchema).toContain('"enum":["push","email","sms","slack_dm"]');
  });

  it("parses the complete documented example and preserves clean JSON Schema output", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      timezone: "Europe/Paris",
      workingHours: {
        "eu-biz": {
          windows: [
            {
              days: ["mon", "tue", "wed", "thu"],
              start: "09:00",
              end: "18:00",
            },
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
          id: "check-hours",
          type: "branch",
          label: "Check working hours and severity",
          cases: [
            {
              label: "Business hours & critical",
              when: {
                type: "all",
                conditions: [
                  { type: "working_hours", workingHours: "eu-biz" },
                  {
                    type: "field",
                    path: "severity",
                    op: "in",
                    value: ["critical", "major"],
                  },
                ],
              },
              then: [
                {
                  id: "repeat-nudge",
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
                      type: "notify",
                      targets: [{ type: "channel", notificationId: 101 }],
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
              id: "wait-next-biz-hours",
              type: "wait_until",
              workingHours: "eu-biz",
              maxWait: "3d",
            },
            { type: "end", reason: "Done" },
          ],
        },
      ],
    };

    const parsed = escalationPathDefinitionSchema.safeParse(def);
    expect(parsed.success).toBe(true);

    const jsonSchema = escalationPathJsonSchema as Record<string, unknown>;
    const defs = jsonSchema.$defs as Record<string, unknown> | undefined;
    expect(defs).toBeDefined();
    expect(Object.keys(defs ?? {})).toContain("EscalationStep");
    expect(Object.keys(defs ?? {})).toContain("Condition");
    expect(JSON.stringify(jsonSchema)).not.toContain("__schema0");
    // Ensures no intersection-generated `not: {}` bloat
    expect(JSON.stringify(jsonSchema)).not.toContain('"not":{}');
    // Concise descriptions are present
    expect(JSON.stringify(jsonSchema)).toContain("workingHours");
  });

  it("rejects incompatible operator/value pairs via superRefine", () => {
    const base = (when: unknown) => ({
      schemaVersion: 1,
      steps: [
        {
          type: "branch",
          cases: [
            {
              when,
              then: [{ type: "end" }],
            },
          ],
        },
      ],
    });

    // exists must not take value
    expect(
      escalationPathDefinitionSchema.safeParse(
        base({ type: "field", path: "severity", op: "exists", value: true }),
      ).success,
    ).toBe(false);

    // in requires array
    expect(
      escalationPathDefinitionSchema.safeParse(
        base({ type: "field", path: "severity", op: "in", value: "critical" }),
      ).success,
    ).toBe(false);

    // gt requires number
    expect(
      escalationPathDefinitionSchema.safeParse(
        base({ type: "field", path: "elapsedSeconds", op: "gt", value: "60" }),
      ).success,
    ).toBe(false);

    // starts_with requires string
    expect(
      escalationPathDefinitionSchema.safeParse(
        base({
          type: "field",
          path: "title",
          op: "starts_with",
          value: 123,
        }),
      ).success,
    ).toBe(false);

    // caseInsensitive forbidden on gt
    expect(
      escalationPathDefinitionSchema.safeParse(
        base({
          type: "field",
          path: "elapsedSeconds",
          op: "gt",
          value: 60,
          caseInsensitive: true,
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects invalid ID slugs and empty repeat.steps", () => {
    expect(
      escalationPathDefinitionSchema.safeParse({
        schemaVersion: 1,
        steps: [
          {
            id: "Bad ID!",
            type: "wait",
            duration: "5m",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      escalationPathDefinitionSchema.safeParse({
        schemaVersion: 1,
        steps: [
          {
            type: "repeat",
            maxIterations: 2,
            steps: [],
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("normalizeEscalationPath", () => {
  it("preserves explicit IDs verbatim and avoids forward collisions", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        // Omitted ID wait appears BEFORE explicit id: "wait-1".
        // Pass 1 must reserve "wait-1" so this gets "wait-2" (or another non-colliding ID).
        { type: "wait", duration: "5m" },
        { id: "wait-1", type: "wait", duration: "10m" },
        {
          id: "check-hours",
          type: "branch",
          cases: [
            {
              when: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "critical",
              },
              then: [
                {
                  type: "notify",
                  label: "Alert Primary!",
                  targets: [{ type: "channel", notificationId: 1 }],
                  urgency: "high",
                },
              ],
            },
          ],
          else: [{ type: "end" }],
        },
      ],
    };

    const normalized = normalizeEscalationPath(def);
    expect(normalized.steps[1]?.id).toBe("wait-1");
    expect(normalized.steps[0]?.id).not.toBe("wait-1");
    expect(normalized.steps[0]?.id).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
    const branch = normalized.steps[2];
    expect(branch?.type).toBe("branch");
    if (branch?.type === "branch") {
      expect(branch.cases[0]?.id).toBe("check-hours-case-0");
      expect(branch.cases[0]?.then[0]?.id).toBe("alert-primary");
      expect(branch.else?.[0]?.id).toBe("end-1");
    }
  });

  it("is strictly idempotent", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        {
          type: "notify",
          targets: [{ type: "channel", notificationId: 1 }],
          urgency: "high",
        },
        { type: "wait", duration: "5m" },
        {
          type: "branch",
          cases: [
            {
              when: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "critical",
              },
              then: [{ type: "wait", duration: "1m" }],
            },
          ],
        },
      ],
    };

    const once = normalizeEscalationPath(def);
    const twice = normalizeEscalationPath(once);
    expect(twice).toEqual(once);
  });

  it("deduplicates colliding label slugs and caps length at 64 chars", () => {
    const longLabel = "A very long escalation step label ".repeat(4);
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        { type: "wait", label: longLabel, duration: "1m" },
        { type: "wait", label: longLabel, duration: "2m" },
      ],
    };
    const normalized = normalizeEscalationPath(def);
    const id0 = normalized.steps[0]?.id ?? "";
    const id1 = normalized.steps[1]?.id ?? "";
    expect(id0).not.toBe(id1);
    expect(id0.length).toBeLessThanOrEqual(64);
    expect(id1.length).toBeLessThanOrEqual(64);
    expect(id0).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
    expect(id1).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
  });

  it("slugifies leading, repeated, and trailing separators linearly", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        { type: "wait", label: "___---Hello__--World___", duration: "1m" },
        { type: "wait", label: "a---!@#---b", duration: "1m" },
        { type: "wait", label: "---___!!!", duration: "1m" },
        { type: "wait", label: `${"-".repeat(50_000)}a`, duration: "1m" },
      ],
    };

    const normalized = normalizeEscalationPath(def);
    expect(normalized.steps.map((s) => s.id)).toEqual([
      "hello__-world",
      "a-b",
      "wait-1",
      "a",
    ]);
  });
});

describe("extractChannelNotificationIds", () => {
  it("collects unique channel IDs across nested branch and repeat steps and ignores non-channel targets", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        {
          type: "notify",
          targets: [
            { type: "channel", notificationId: 1 },
            { type: "user", userId: 99 },
          ],
          urgency: "high",
        },
        {
          type: "branch",
          cases: [
            {
              when: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "critical",
              },
              then: [
                {
                  type: "notify",
                  targets: [
                    { type: "channel", notificationId: 2 },
                    { type: "channel", notificationId: 1 },
                    { type: "schedule", scheduleId: 7 },
                  ],
                  urgency: "high",
                },
              ],
            },
          ],
          else: [
            {
              type: "notify",
              targets: [{ type: "channel", notificationId: 3 }],
              urgency: "low",
            },
          ],
        },
        {
          type: "repeat",
          maxIterations: 2,
          steps: [
            {
              type: "notify",
              targets: [
                { type: "channel", notificationId: 4 },
                { type: "channel", notificationId: 2 },
              ],
              urgency: "high",
            },
            { type: "wait", duration: "5m" },
          ],
        },
      ],
    };

    expect(extractChannelNotificationIds(def)).toEqual([1, 2, 3, 4]);
  });

  it("returns an empty array when a definition has no channel targets", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        {
          type: "notify",
          targets: [
            { type: "user", userId: 10 },
            { type: "schedule", scheduleId: 20 },
          ],
          urgency: "low",
        },
        { type: "wait", duration: "1m" },
        { type: "end" },
      ],
    };

    expect(extractChannelNotificationIds(def)).toEqual([]);
  });
});

describe("extractUserIds", () => {
  it("collects unique user IDs across nested branches and repeats", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      steps: [
        {
          type: "notify",
          targets: [{ type: "user", userId: 1 }],
          urgency: "high",
        },
        {
          type: "branch",
          cases: [
            {
              when: {
                type: "field",
                path: "severity",
                op: "eq",
                value: "critical",
              },
              then: [
                {
                  type: "notify",
                  targets: [{ type: "user", userId: 2 }],
                  urgency: "high",
                },
              ],
            },
          ],
          else: [
            {
              type: "repeat",
              maxIterations: 2,
              steps: [
                {
                  type: "notify",
                  targets: [{ type: "user", userId: 1 }],
                  urgency: "high",
                },
                { type: "wait", duration: "5m" },
              ],
            },
          ],
        },
      ],
    };

    expect(extractUserIds(def)).toEqual([1, 2]);
  });
});

describe("triggers schema, normalization, and extractors", () => {
  it("normalizes trigger IDs idempotently without shifting step IDs and extracts unique source IDs", () => {
    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      triggers: [
        { type: "alert_source", sourceIds: [12, 19] },
        {
          id: "alert-source-1",
          type: "alert_source",
          sourceIds: [12, 25],
          sourceKinds: ["datadog"],
        },
        { type: "alert_source", label: "Sentry Payments!" },
      ],
      steps: [
        {
          type: "notify",
          targets: [{ type: "channel", notificationId: 1 }],
          urgency: "high",
        },
      ],
    };

    expect(escalationPathDefinitionSchema.safeParse(def).success).toBe(true);
    expect(hasAlertSourceTriggers(def)).toBe(true);
    expect(hasAlertSourceTriggers({ schemaVersion: 1, steps: def.steps })).toBe(
      false,
    );
    expect(extractAlertSourceIds(def)).toEqual([12, 19, 25]);

    const once = normalizeEscalationPath(def);
    expect(once.triggers?.map((t) => t.id)).toEqual([
      "alert-source-2",
      "alert-source-1",
      "sentry-payments",
    ]);
    expect(once.steps[0]?.id).toBe("notify-1");
    expect(normalizeEscalationPath(once)).toEqual(once);
  });
});
