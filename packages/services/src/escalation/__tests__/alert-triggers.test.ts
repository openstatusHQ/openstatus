import { and, db, eq, sql } from "@openstatus/db";
import {
  type AlertSource,
  alert,
  alertSource,
  escalationPath,
  escalationRun,
  notification,
  outbox,
} from "@openstatus/db/src/schema";
import type { EscalationPathDefinition } from "@openstatus/escalation";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import { createAlertSource } from "../../alert/create";
import { processAlertEvent } from "../../alert/process";
import { receiveAlertEvent } from "../../alert/receive";
import { sweepAlerts } from "../../alert/sweep";
import { updateAlertSource } from "../../alert/update";
import type { DB, ServiceContext } from "../../context";
import { ValidationError } from "../../errors";
import {
  acknowledgeEscalationRun,
  cancelEscalationRun,
  createEscalationPath,
  escalationRunSubjectKey,
  getEscalationPath,
  listEscalationRunEvents,
  resolveEscalationRun,
  updateEscalationPath,
} from "../index";

let ctx: ServiceContext;
let otherCtx: ServiceContext;
let channelId: number;
let savedFeatures: string | undefined;

beforeAll(async () => {
  const processEnv: Record<string, string | undefined> = process.env;
  savedFeatures = processEnv.OPENSTATUS_FEATURES;
  processEnv.OPENSTATUS_FEATURES = "alerts";

  const team = await createWorkspaceFixture("team");
  ctx = makeUserCtx(team.workspace, { userId: team.userId });

  const other = await createWorkspaceFixture("team");
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });

  const ch = await db
    .insert(notification)
    .values({
      name: "Ops Slack",
      provider: "slack",
      data: '{"slack":"https://hooks.slack.com/services/T00/B00/XXX"}',
      workspaceId: team.workspace.id,
    })
    .returning({ id: notification.id })
    .get();
  if (!ch) throw new Error("Failed to seed channel");
  channelId = ch.id;
});

afterAll(() => {
  const processEnv: Record<string, string | undefined> = process.env;
  if (savedFeatures === undefined) {
    delete processEnv.OPENSTATUS_FEATURES;
  } else {
    processEnv.OPENSTATUS_FEATURES = savedFeatures;
  }
});

const JSON_HEADERS = { "Content-Type": "application/json" };

async function passthroughSource(
  tx: DB,
  serviceCtx: ServiceContext,
  name: string,
): Promise<AlertSource> {
  const source = await createAlertSource({
    ctx: { ...serviceCtx, db: tx },
    input: { name, kind: "webhook" },
  });
  return updateAlertSource({
    ctx: { ...serviceCtx, db: tx },
    input: {
      id: source.id,
      mapping: {
        fields: {
          action: { path: "body.action" },
          dedupKey: { path: "body.dedupKey" },
          title: { path: "body.title" },
          severity: { path: "body.severity" },
          description: { path: "body.description" },
          sourceUrl: { path: "body.sourceUrl" },
          labels: { path: "body.labels" },
        },
      },
    },
  });
}

async function sendAlert(
  tx: DB,
  source: AlertSource,
  fields: Record<string, unknown>,
) {
  const received = await receiveAlertEvent({
    kind: source.kind,
    token: source.token,
    headers: JSON_HEADERS,
    rawBody: JSON.stringify({
      action: "trigger",
      dedupKey: "dedup-1",
      title: "DB latency spike",
      severity: "minor",
      ...fields,
    }),
    db: tx,
  });
  if (received.kind !== "accepted") {
    throw new Error(`Expected accepted, got ${received.kind}`);
  }
  return processAlertEvent({ eventId: received.eventId, db: tx });
}

function notifyStep(id = "n1"): EscalationPathDefinition["steps"] {
  return [
    {
      id,
      type: "notify",
      targets: [{ type: "channel", notificationId: channelId }],
      urgency: "high",
      message: "[{{source.kind}}] {{severity}}: {{title}}",
    },
  ];
}

describe("alert triggers -> escalation integration", () => {
  test("validates alert source ownership, maintains hasAlertTriggers, and describes Triggers", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const ownSource = await passthroughSource(tx, ctx, "Own Webhook");
      const otherSource = await passthroughSource(tx, otherCtx, "Other WS");

      await expect(
        createEscalationPath({
          ctx: c,
          input: {
            name: "Cross WS",
            slug: "cross-ws-src",
            definition: {
              schemaVersion: 1,
              triggers: [{ type: "alert_source", sourceIds: [otherSource.id] }],
              steps: notifyStep(),
            },
          },
        }),
      ).rejects.toThrow(ValidationError);

      const created = await createEscalationPath({
        ctx: c,
        input: {
          name: "Alert Path",
          slug: "alert-path-desc",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "own-critical",
                type: "alert_source",
                label: "Own critical alerts",
                sourceIds: [ownSource.id],
                where: {
                  type: "field",
                  path: "severity",
                  op: "eq",
                  value: "critical",
                },
              },
            ],
            steps: notifyStep(),
          },
        },
      });
      expect(created.hasAlertTriggers).toBe(true);

      const fetched = await getEscalationPath({
        ctx: c,
        input: { id: created.id },
      });
      expect(fetched.descriptionMarkdown).toContain("## Triggers");
      expect(fetched.descriptionMarkdown).toContain("Own critical alerts");
      expect(fetched.descriptionMarkdown).toContain(
        `Own Webhook (webhook, #${ownSource.id})`,
      );

      const cleared = await updateEscalationPath({
        ctx: c,
        input: {
          id: created.id,
          definition: { schemaVersion: 1, steps: notifyStep() },
        },
      });
      expect(cleared.hasAlertTriggers).toBe(false);
    });
  });

  test("fan-out across paths, first-match-wins per path, and source.* vs attributes.* isolation", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await passthroughSource(tx, ctx, "Payments Hook");

      const teamPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Team On-Call",
          slug: "team-oncall-fanout",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "payments-env",
                type: "alert_source",
                sourceIds: [source.id],
                where: {
                  type: "all",
                  conditions: [
                    {
                      type: "field",
                      path: "attributes.source",
                      op: "eq",
                      value: "label-val",
                    },
                    {
                      type: "field",
                      path: "source.kind",
                      op: "eq",
                      value: "webhook",
                    },
                  ],
                },
              },
              {
                id: "fallback-wildcard",
                type: "alert_source",
                sourceIds: [source.id],
              },
            ],
            steps: notifyStep(),
          },
        },
      });

      const execPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Exec P1",
          slug: "exec-p1-fanout",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "any-critical",
                type: "alert_source",
                where: {
                  type: "field",
                  path: "severity",
                  op: "eq",
                  value: "critical",
                },
              },
            ],
            steps: notifyStep(),
          },
        },
      });

      const unmatchedPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Sentry Only",
          slug: "sentry-only-fanout",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "sentry-kind",
                type: "alert_source",
                sourceKinds: ["sentry"],
              },
            ],
            steps: notifyStep(),
          },
        },
      });

      const processed = await sendAlert(tx, source, {
        severity: "critical",
        sourceUrl: "https://example.com/alerts/1",
        labels: { env: "prod", source: "label-val" },
      });

      expect(processed?.result?.opened).toBe(1);
      expect(processed?.escalationsStarted).toBe(2);

      const runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.workspaceId, ctx.workspace.id))
        .all();
      const byPath = new Map(runs.map((r) => [r.pathId, r]));
      expect(byPath.has(teamPath.id)).toBe(true);
      expect(byPath.has(execPath.id)).toBe(true);
      expect(byPath.has(unmatchedPath.id)).toBe(false);

      const teamRun = byPath.get(teamPath.id);
      expect(teamRun?.alertId).toBeGreaterThan(0);
      expect(teamRun?.triggerPayload).toMatchObject({
        attributes: { env: "prod", source: "label-val" },
        source: {
          id: source.id,
          kind: "webhook",
          name: "Payments Hook",
          dedupKey: "dedup-1",
          url: "https://example.com/alerts/1",
          triggerId: "payments-env",
        },
      });
    });
  });

  test("late-triggers on minor->critical, never cancels on critical->minor, and does not restart canceled runs", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await passthroughSource(tx, ctx, "Upgrade Hook");

      const allPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "All Severities",
          slug: "all-sev-upgrade",
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "all", type: "alert_source", sourceIds: [source.id] },
            ],
            steps: notifyStep(),
          },
        },
      });

      const criticalPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Critical Only",
          slug: "crit-only-upgrade",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "crit",
                type: "alert_source",
                sourceIds: [source.id],
                where: {
                  type: "field",
                  path: "severity",
                  op: "eq",
                  value: "critical",
                },
              },
            ],
            steps: notifyStep(),
          },
        },
      });

      // Open as minor -> only allPath triggers
      const openRes = await sendAlert(tx, source, {
        severity: "minor",
        labels: { env: "prod" },
      });
      expect(openRes?.escalationsStarted).toBe(1);

      let runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.workspaceId, ctx.workspace.id))
        .all();
      expect(runs.map((r) => r.pathId)).toEqual([allPath.id]);
      const allRun = runs[0];
      if (!allRun) throw new Error("Expected initial run");

      // Severity-only update must not copy unchanged trigger labels into liveAttributes
      const upRes = await sendAlert(tx, source, {
        severity: "critical",
        labels: { env: "prod" },
      });
      expect(upRes?.escalationsStarted).toBe(1);

      runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.workspaceId, ctx.workspace.id))
        .all();
      expect(runs).toHaveLength(2);
      const critRun = runs.find((r) => r.pathId === criticalPath.id);
      const allRunAfterSev = runs.find((r) => r.id === allRun.id);
      if (!critRun || !allRunAfterSev) {
        throw new Error("Expected both critical and all runs");
      }
      expect(allRunAfterSev.severity).toBe("critical");
      expect(allRunAfterSev.liveAttributes).toEqual({});
      const sevEvents = await listEscalationRunEvents({
        ctx: c,
        input: { runId: allRun.id },
      });
      const sevEvent = sevEvents.find((e) => e.type === "live_state_updated");
      expect(sevEvent).toBeDefined();
      expect(sevEvent?.metadata).not.toHaveProperty("liveAttributes");

      // Added label records only the diff; removing it clears it; removing an initial label tombstones it as null
      await sendAlert(tx, source, {
        severity: "critical",
        labels: { env: "prod", owner: "payments" },
      });
      const allRunWithOwner = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.id, allRun.id))
        .get();
      expect(allRunWithOwner?.liveAttributes).toEqual({ owner: "payments" });

      await sendAlert(tx, source, {
        severity: "critical",
        labels: {},
      });
      const allRunCleared = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.id, allRun.id))
        .get();
      expect(allRunCleared?.liveAttributes).toEqual({ env: null });
      expect(allRunCleared?.triggerPayload.attributes).toEqual({ env: "prod" });

      // Human cancels critRun; repeat downgrading to minor does NOT cancel allRun and does NOT restart critRun
      await cancelEscalationRun({ ctx: c, input: { runId: critRun.id } });
      await sendAlert(tx, source, {
        severity: "minor",
        labels: { env: "prod" },
      });
      await sendAlert(tx, source, {
        severity: "critical",
        labels: { env: "prod", extra: "1" },
      });

      runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.workspaceId, ctx.workspace.id))
        .all();
      expect(runs).toHaveLength(2);
      expect(runs.find((r) => r.id === allRun.id)?.status).toBe("running");
      expect(runs.find((r) => r.id === critRun.id)?.status).toBe("canceled");
    });
  });

  test("upstream resolve & expiry close running+acknowledged runs, while manual run resolve leaves alert firing", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await passthroughSource(tx, ctx, "Resolve Hook");

      const p1 = await createEscalationPath({
        ctx: c,
        input: {
          name: "P1",
          slug: "resolve-p1",
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "t1", type: "alert_source", sourceIds: [source.id] },
            ],
            steps: notifyStep(),
          },
        },
      });
      const p2 = await createEscalationPath({
        ctx: c,
        input: {
          name: "P2",
          slug: "resolve-p2",
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "t2", type: "alert_source", sourceIds: [source.id] },
            ],
            steps: notifyStep(),
          },
        },
      });

      // Alert 1: manually resolve p1 run -> alert remains firing; then sender resolves -> p2 run (acknowledged) auto-resolves
      await sendAlert(tx, source, { dedupKey: "a-1", severity: "critical" });
      const alert1 = await tx
        .select()
        .from(alert)
        .where(and(eq(alert.sourceId, source.id), eq(alert.dedupKey, "a-1")))
        .get();
      if (!alert1) throw new Error("Expected alert1");
      const a1Runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.alertId, alert1.id))
        .all();
      const r1 = a1Runs.find((r) => r.pathId === p1.id);
      const r2 = a1Runs.find((r) => r.pathId === p2.id);
      if (!r1 || !r2) throw new Error("Expected both runs for alert1");

      await resolveEscalationRun({ ctx: c, input: { runId: r1.id } });
      const alert1AfterManual = await tx
        .select()
        .from(alert)
        .where(eq(alert.id, alert1.id))
        .get();
      expect(alert1AfterManual?.status).toBe("firing");

      await acknowledgeEscalationRun({ ctx: c, input: { runId: r2.id } });
      await sendAlert(tx, source, { action: "resolve", dedupKey: "a-1" });
      const r2After = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.id, r2.id))
        .get();
      expect(r2After?.status).toBe("resolved");
      const r2Pending = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.subjectKey, escalationRunSubjectKey(r2.id)),
            eq(outbox.deliveryStatus, "pending"),
          ),
        )
        .all();
      expect(r2Pending).toHaveLength(0);

      // Alert 2: expiry sweep resolves running escalation runs
      await tx
        .update(alertSource)
        .set({ expireAfterMinutes: 10 })
        .where(eq(alertSource.id, source.id));
      await sendAlert(tx, source, { dedupKey: "a-2", severity: "major" });
      const alert2 = await tx
        .select()
        .from(alert)
        .where(and(eq(alert.sourceId, source.id), eq(alert.dedupKey, "a-2")))
        .get();
      if (!alert2) throw new Error("Expected alert2");
      const oldDate = new Date(Date.now() - 60 * 60 * 1000);
      await tx
        .update(alert)
        .set({ lastSeenAt: oldDate })
        .where(eq(alert.id, alert2.id));

      await sweepAlerts({ db: tx });
      const a2Runs = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.alertId, alert2.id))
        .all();
      expect(a2Runs.length).toBe(2);
      expect(a2Runs.every((r) => r.status === "resolved")).toBe(true);
      for (const run of a2Runs) {
        const pending = await tx
          .select()
          .from(outbox)
          .where(
            and(
              eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
              eq(outbox.deliveryStatus, "pending"),
            ),
          )
          .all();
        expect(pending).toHaveLength(0);
      }
    });
  });

  test("disabled path and stale deleted sourceId never roll back alert ingestion", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const activeSource = await passthroughSource(tx, ctx, "Active Source");
      const deletedSource = await passthroughSource(tx, ctx, "Temp Source");

      await createEscalationPath({
        ctx: c,
        input: {
          name: "Disabled Path",
          slug: "disabled-alert-path",
          enabled: false,
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "d1", type: "alert_source", sourceIds: [activeSource.id] },
            ],
            steps: notifyStep(),
          },
        },
      });
      await createEscalationPath({
        ctx: c,
        input: {
          name: "Stale Source Path",
          slug: "stale-source-path",
          definition: {
            schemaVersion: 1,
            triggers: [
              {
                id: "s1",
                type: "alert_source",
                sourceIds: [deletedSource.id],
              },
            ],
            steps: notifyStep(),
          },
        },
      });

      const corruptPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Corrupt Path",
          slug: "corrupt-alert-path",
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "c1", type: "alert_source", sourceIds: [activeSource.id] },
            ],
            steps: notifyStep(),
          },
        },
      });
      await tx
        .update(escalationPath)
        .set({
          definition: sql`'{"schemaVersion":1,"triggers":[{"id":"c1","type":"alert_source"}],"steps":null}'`,
        })
        .where(eq(escalationPath.id, corruptPath.id));

      const healthyPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Healthy Path",
          slug: "healthy-alert-path",
          definition: {
            schemaVersion: 1,
            triggers: [
              { id: "h1", type: "alert_source", sourceIds: [activeSource.id] },
            ],
            steps: notifyStep(),
          },
        },
      });

      await tx.delete(alertSource).where(eq(alertSource.id, deletedSource.id));

      const res = await sendAlert(tx, activeSource, { severity: "critical" });
      expect(res?.status).toBe("processed");
      expect(res?.result?.opened).toBe(1);
      expect(res?.escalationsStarted).toBe(1);
      const startedRuns = await tx
        .select()
        .from(escalationRun)
        .where(eq(escalationRun.workspaceId, ctx.workspace.id))
        .all();
      expect(startedRuns.map((r) => r.pathId)).toEqual([healthyPath.id]);
    });
  });
});
