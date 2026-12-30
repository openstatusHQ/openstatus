import {
  type WorkingHoursDefinition,
  normalizeEscalationPath,
} from "@openstatus/escalation";

import type { escalationPath } from "../schema";

type InsertEscalationPath = typeof escalationPath.$inferInsert;

const business: WorkingHoursDefinition = {
  windows: [
    {
      days: ["mon", "tue", "wed", "thu", "fri"],
      start: "09:00",
      end: "17:00",
    },
  ],
};

// channel 1 is the workspace's seeded "On-call email"
const channel = { type: "channel" as const, notificationId: 1 };

/** One path per shape the editor draws: a plain sequence, every step type nested, and a disabled one. */
export function escalationPathsSeed(): InsertEscalationPath[] {
  return [
    {
      id: 1,
      workspaceId: 1,
      name: "Production API",
      description: "Notify, wait for an acknowledgement, notify again.",
      enabled: true,
      createdBy: 1,
      updatedBy: 1,
      definition: normalizeEscalationPath({
        schemaVersion: 1,
        timezone: "Europe/Berlin",
        workingHours: { business },
        triggers: [{ id: "any-alert", type: "alert_source" }],
        steps: [
          { id: "first", type: "notify", urgency: "high", targets: [channel] },
          { id: "ack", type: "wait", duration: "5m" },
          { id: "again", type: "notify", urgency: "high", targets: [channel] },
        ],
      }),
    },
    {
      id: 2,
      workspaceId: 1,
      name: "Follow the sun",
      description:
        "Critical alerts page at once; the rest wait for working hours.",
      enabled: true,
      createdBy: 1,
      updatedBy: 1,
      definition: normalizeEscalationPath({
        schemaVersion: 1,
        timezone: "Europe/Berlin",
        workingHours: { business },
        triggers: [
          {
            id: "serious",
            type: "alert_source",
            where: {
              type: "field",
              path: "severity",
              op: "in",
              value: ["critical", "major"],
            },
          },
        ],
        steps: [
          {
            id: "by-severity",
            type: "branch",
            cases: [
              {
                id: "critical",
                when: {
                  type: "field",
                  path: "severity",
                  op: "in",
                  value: ["critical"],
                },
                // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
                then: [
                  {
                    id: "page",
                    type: "notify",
                    urgency: "high",
                    targets: [channel],
                  },
                ],
              },
              {
                id: "off-hours",
                when: {
                  type: "not",
                  condition: {
                    type: "working_hours",
                    workingHours: "business",
                  },
                },
                // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
                then: [
                  {
                    id: "hold",
                    type: "wait_until",
                    workingHours: "business",
                    maxWait: "12h",
                  },
                ],
              },
            ],
            else: [
              {
                id: "heads-up",
                type: "notify",
                urgency: "low",
                targets: [channel],
              },
            ],
          },
          { id: "ack", type: "wait", duration: "1h30m" },
          {
            id: "chase",
            type: "repeat",
            maxIterations: 3,
            steps: [
              {
                id: "remind",
                type: "notify",
                urgency: "high",
                targets: [channel],
              },
              { id: "pause", type: "wait", duration: "15m" },
            ],
          },
          { id: "give-up", type: "end", reason: "Nobody acknowledged" },
        ],
      }),
    },
    {
      id: 3,
      workspaceId: 1,
      name: "Staging",
      description: "Low urgency, started through the API only.",
      enabled: false,
      createdBy: 1,
      updatedBy: 1,
      definition: normalizeEscalationPath({
        schemaVersion: 1,
        steps: [
          { id: "note", type: "notify", urgency: "low", targets: [channel] },
        ],
      }),
    },
  ];
}
