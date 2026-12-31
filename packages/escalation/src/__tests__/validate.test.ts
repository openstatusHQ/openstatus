import { describe, expect, it } from "vitest";

import type { EscalationPathDefinition } from "../schema";
import { validateEscalationPath } from "../validate";

describe("validateEscalationPath", () => {
  const validBase = (
    overrides: Partial<EscalationPathDefinition> = {},
  ): EscalationPathDefinition => ({
    schemaVersion: 1,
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
    },
    steps: [
      {
        id: "notify-1",
        type: "notify",
        targets: [{ type: "channel", notificationId: 1 }],
        urgency: "high",
        title: "[{{severity}}] {{title}}",
        message: "Cluster {{attributes.k8s.cluster.name}} alert",
      },
      { id: "wait-1", type: "wait", duration: "5m" },
    ],
    ...overrides,
  });

  it("accepts a valid escalation path with no errors or warnings", () => {
    const result = validateEscalationPath(validBase());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("rejects duplicate explicit IDs across steps and cases", () => {
    const result = validateEscalationPath(
      validBase({
        steps: [
          { id: "dup", type: "wait", duration: "1m" },
          {
            id: "branch-1",
            type: "branch",
            cases: [
              {
                id: "dup",
                when: { type: "working_hours", workingHours: "eu-biz" },
                then: [{ type: "end" }],
              },
            ],
          },
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "duplicate_id")).toBe(true);
  });

  it("enforces max nesting depth (6) and max total nodes (100)", () => {
    // Depth 7 nested branches
    let inner: EscalationPathDefinition["steps"] = [{ type: "end" }];
    for (let i = 0; i < 7; i += 1) {
      inner = [
        {
          type: "branch",
          cases: [
            {
              when: { type: "working_hours", workingHours: "eu-biz" },
              then: inner,
            },
          ],
        },
      ];
    }
    const tooDeep = validateEscalationPath(validBase({ steps: inner }));
    expect(tooDeep.valid).toBe(false);
    expect(tooDeep.errors.some((e) => e.code === "max_depth_exceeded")).toBe(
      true,
    );

    // 101 nodes
    const manySteps: EscalationPathDefinition["steps"] = Array.from(
      { length: 101 },
      () => ({ type: "wait" as const, duration: "1s" }),
    );
    const tooMany = validateEscalationPath(validBase({ steps: manySteps }));
    expect(tooMany.valid).toBe(false);
    expect(tooMany.errors.some((e) => e.code === "max_nodes_exceeded")).toBe(
      true,
    );
  });

  it("rejects invalid durations, overflow durations, and invalid repeat bounds/empty steps", () => {
    const result = validateEscalationPath(
      validBase({
        steps: [
          { type: "wait", duration: "99999999999999999999d" },
          { type: "wait_until", workingHours: "eu-biz", maxWait: "8d" },
          { type: "repeat", maxIterations: 21, steps: [] },
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "invalid_duration")).toBe(true);
    expect(
      result.errors.some((e) => e.code === "invalid_repeat_max_iterations"),
    ).toBe(true);
    expect(result.errors.some((e) => e.code === "empty_repeat_steps")).toBe(
      true,
    );
  });

  it("enforces static zero-wait loop guard across branch, nested repeat, and wait_until", () => {
    // 1. branch without else
    const noElse = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "repeat",
            maxIterations: 3,
            steps: [
              {
                type: "branch",
                cases: [
                  {
                    when: { type: "working_hours", workingHours: "eu-biz" },
                    then: [{ type: "wait", duration: "5m" }],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(noElse.valid).toBe(false);
    expect(
      noElse.errors.some((e) => e.code === "repeat_missing_guaranteed_wait"),
    ).toBe(true);

    // 2. nested repeat with stopWhen does not guarantee a wait for outer repeat
    const nestedWithStop = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "repeat",
            maxIterations: 2,
            steps: [
              {
                type: "repeat",
                maxIterations: 2,
                stopWhen: {
                  type: "field",
                  path: "severity",
                  op: "eq",
                  value: "minor",
                },
                steps: [{ type: "wait", duration: "5m" }],
              },
            ],
          },
        ],
      }),
    );
    expect(nestedWithStop.valid).toBe(false);
    expect(
      nestedWithStop.errors.some(
        (e) => e.code === "repeat_missing_guaranteed_wait",
      ),
    ).toBe(true);

    // 3. wait_until alone does not guarantee a wait (0s no-op when in-window)
    const waitUntilOnly = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "repeat",
            maxIterations: 2,
            steps: [{ type: "wait_until", workingHours: "eu-biz" }],
          },
        ],
      }),
    );
    expect(waitUntilOnly.valid).toBe(false);
    expect(
      waitUntilOnly.errors.some(
        (e) => e.code === "repeat_missing_guaranteed_wait",
      ),
    ).toBe(true);

    // 4. branch where then hits wait and else hits end IS valid!
    const validBranch = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "repeat",
            maxIterations: 3,
            steps: [
              {
                type: "branch",
                cases: [
                  {
                    when: { type: "working_hours", workingHours: "eu-biz" },
                    then: [{ type: "wait", duration: "5m" }],
                  },
                ],
                else: [{ type: "end", reason: "Stop" }],
              },
            ],
          },
        ],
      }),
    );
    expect(validBranch.valid).toBe(true);

    // 5. nested repeat WITHOUT stopWhen guarantees a wait
    const nestedNoStop = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "repeat",
            maxIterations: 2,
            steps: [
              {
                type: "repeat",
                maxIterations: 2,
                steps: [{ type: "wait", duration: "5m" }],
              },
            ],
          },
        ],
      }),
    );
    expect(nestedNoStop.valid).toBe(true);
  });

  it("validates workingHours references with Object.hasOwn and rejects prototype keys", () => {
    const protoRef = validateEscalationPath(
      validBase({
        steps: [
          { type: "wait_until", workingHours: "toString" },
          { type: "wait_until", workingHours: "__proto__" },
          {
            type: "branch",
            cases: [
              {
                when: { type: "working_hours", workingHours: "constructor" },
                then: [{ type: "end" }],
              },
            ],
          },
        ],
      }),
    );
    expect(protoRef.valid).toBe(false);
    expect(
      protoRef.errors.filter((e) => e.code === "unknown_working_hours").length,
    ).toBe(3);
  });

  it("rejects untrimmed severity numeric ops and caseInsensitive: false on disallowed ops", () => {
    const result = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "branch",
            cases: [
              {
                when: {
                  type: "field",
                  path: " severity ",
                  op: "gte",
                  value: 1,
                },
                then: [{ type: "end" }],
              },
              {
                when: {
                  type: "field",
                  path: "elapsedSeconds",
                  op: "gt",
                  value: 10,
                  caseInsensitive: false,
                },
                then: [{ type: "end" }],
              },
            ],
          },
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "numeric_op_on_severity")).toBe(
      true,
    );
    expect(
      result.errors.some((e) => e.code === "invalid_field_operator_value"),
    ).toBe(true);
  });

  it("validates timezones (including root inheritance), HH:MM format, and start !== end", () => {
    const missingTz = validateEscalationPath({
      schemaVersion: 1,
      steps: [
        {
          type: "wait_until",
          workingHours: {
            windows: [{ days: ["mon"], start: "09:00", end: "17:00" }],
          },
        },
      ],
    });
    expect(missingTz.valid).toBe(false);
    expect(missingTz.errors.some((e) => e.code === "missing_timezone")).toBe(
      true,
    );

    const badTzAndWindow = validateEscalationPath(
      validBase({
        timezone: "Mars/Base",
        workingHours: {
          bad: {
            windows: [
              { days: ["mon"], start: "09:00", end: "09:00" },
              { days: [], start: "9:00", end: "25:00" },
            ],
          },
        },
      }),
    );
    expect(badTzAndWindow.valid).toBe(false);
    expect(
      badTzAndWindow.errors.some((e) => e.code === "invalid_timezone"),
    ).toBe(true);
    expect(badTzAndWindow.errors.some((e) => e.code === "invalid_window")).toBe(
      true,
    );
    expect(
      badTzAndWindow.errors.some((e) => e.code === "invalid_clock_time"),
    ).toBe(true);
    expect(
      badTzAndWindow.errors.some((e) => e.code === "empty_window_days"),
    ).toBe(true);
  });

  it("statically validates field.path, loop.* scoping, severity numeric ops, and templates", () => {
    const result = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "notify",
            targets: [{ type: "channel", notificationId: 1 }],
            urgency: "high",
            message: "Bad root {{env}} and outside loop {{loop.iteration}}",
          },
          {
            type: "repeat",
            maxIterations: 2,
            stopWhen: {
              type: "field",
              path: "loop.iteration",
              op: "eq",
              value: 2,
            },
            steps: [
              {
                type: "notify",
                targets: [{ type: "channel", notificationId: 1 }],
                urgency: "high",
                message:
                  "Inside loop {{loop.iteration}}/{{loop.maxIterations}}",
              },
              { type: "wait", duration: "1m" },
            ],
          },
          {
            type: "branch",
            cases: [
              {
                when: { type: "field", path: "severity", op: "gte", value: 2 },
                then: [{ type: "end" }],
              },
              {
                when: {
                  type: "field",
                  path: "trigger.severity",
                  op: "eq",
                  value: "sev0",
                },
                then: [{ type: "end" }],
              },
            ],
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "invalid_path_root")).toBe(
      true,
    );
    expect(result.errors.some((e) => e.code === "loop_path_out_of_scope")).toBe(
      true,
    );
    expect(result.errors.some((e) => e.code === "numeric_op_on_severity")).toBe(
      true,
    );
    expect(
      result.warnings.some((w) => w.code === "unknown_severity_literal"),
    ).toBe(true);
  });

  it("warns for unreachable steps and deferred targets, including push user targets", () => {
    const result = validateEscalationPath(
      validBase({
        steps: [
          {
            type: "notify",
            targets: [
              { type: "channel", notificationId: 1 },
              { type: "user", userId: 2, method: "push" },
              { type: "user", userId: 3 },
              { type: "user", userId: 4, method: "email" },
              { type: "user", userId: 5, method: "sms" },
              { type: "user", userId: 6, method: "slack_dm" },
              { type: "schedule", scheduleId: 3 },
            ],
            urgency: "high",
          },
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
          { type: "end", reason: "Stop early" },
          { type: "wait", duration: "5m" },
        ],
      }),
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(
      result.warnings.some((warning) => warning.code === "unreachable_step"),
    ).toBe(true);
    const deferredWarnings = result.warnings.filter(
      (warning) => warning.code === "deferred_target_type",
    );
    expect(deferredWarnings).toHaveLength(6);
    expect(
      deferredWarnings.some((warning) =>
        warning.message.includes('"schedule"'),
      ),
    ).toBe(true);
    expect(
      deferredWarnings.filter((warning) => warning.message.includes('"user"')),
    ).toHaveLength(5);
    expect(
      result.warnings.some((w) => w.code === "deferred_condition_type"),
    ).toBe(true);
  });

  it("validates triggers, rejects loop/elapsedSeconds in trigger.where, and warns on duplicates", () => {
    const result = validateEscalationPath(
      validBase({
        triggers: [
          {
            id: "dup",
            type: "alert_source",
            sourceIds: [1, 1],
            sourceKinds: ["Datadog", "datadog"],
            where: {
              type: "all",
              conditions: [
                {
                  type: "field",
                  path: "source.kind",
                  op: "eq",
                  value: "datadog",
                },
                {
                  type: "field",
                  path: "elapsedSeconds",
                  op: "gt",
                  value: 60,
                },
                {
                  type: "field",
                  path: "loop.iteration",
                  op: "eq",
                  value: 1,
                },
              ],
            },
          },
          { id: "dup", type: "alert_source" },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "duplicate_trigger_id")).toBe(
      true,
    );
    expect(
      result.errors.filter((e) => e.code === "invalid_trigger_path"),
    ).toHaveLength(2);
    expect(
      result.warnings.some((w) => w.code === "duplicate_trigger_source_id"),
    ).toBe(true);
    expect(
      result.warnings.some((w) => w.code === "duplicate_trigger_source_kind"),
    ).toBe(true);
  });

  describe("unreachable steps", () => {
    const unreachable = (steps: EscalationPathDefinition["steps"]) =>
      validateEscalationPath(validBase({ steps }))
        .warnings.filter((w) => w.code === "unreachable_step")
        .map((w) => w.nodeId);
    const after = { id: "after", type: "wait", duration: "5m" } as const;
    const round = [{ type: "wait", duration: "5m" }, { type: "end" }] as const;
    const when = {
      type: "field",
      path: "severity",
      op: "eq",
      value: "critical",
    } as const;

    it("flags a step after a repeat whose round ends the run", () => {
      expect(
        unreachable([
          { type: "repeat", maxIterations: 2, steps: [...round] },
          after,
        ]),
      ).toEqual(["after"]);
    });

    it("does not when a stopWhen can skip the rounds", () => {
      expect(
        unreachable([
          {
            type: "repeat",
            maxIterations: 2,
            stopWhen: when,
            steps: [...round],
          },
          after,
        ]),
      ).toEqual([]);
    });

    it("flags a step after a branch whose every arm ends the run", () => {
      expect(
        unreachable([
          {
            type: "branch",
            cases: [{ when, then: [{ type: "end" }] }],
            else: [{ type: "end" }],
          },
          after,
        ]),
      ).toEqual(["after"]);
    });

    it("reports a path nested too deep instead of overflowing the stack", () => {
      let steps: EscalationPathDefinition["steps"] = [{ type: "end" }];
      for (let i = 0; i < 3000; i++) {
        steps = [
          { type: "branch", cases: [{ when, then: steps }], else: steps },
        ];
      }
      const result = validateEscalationPath(validBase({ steps }));
      expect(result.errors.some((e) => e.code === "max_depth_exceeded")).toBe(
        true,
      );
    });

    it("does not when an alert can match no case", () => {
      expect(
        unreachable([
          { type: "branch", cases: [{ when, then: [{ type: "end" }] }] },
          after,
        ]),
      ).toEqual([]);
    });
  });
});
