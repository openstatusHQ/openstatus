import { and, db, eq, inArray, sql } from "@openstatus/db";
import {
  alert,
  alertEvent,
  alertSource,
  escalationPath,
  escalationRun,
  escalationRunEvent,
  notification,
  outbox,
  outboxDeadLetter,
  selectWorkspaceSchema,
  workspace,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import type {
  EscalationPathDefinition,
  ScheduleResolver,
} from "@openstatus/escalation";
import type { EscalationNotificationContext } from "@openstatus/notification-base";
import { type Store, createOutbox, createStore } from "@openstatus/outbox";
import type { ServiceContext } from "@openstatus/services";
import {
  createAlertSource,
  receiveAlertEvent,
  updateAlertSource,
} from "@openstatus/services/alert";
import {
  ESCALATION_STEP_DEADLINE_SECONDS,
  acknowledgeEscalationRun,
  createEscalationPath,
  escalationDelivery,
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
  listEscalationRunEvents,
  triggerEscalation,
  updateEscalationRunLiveState,
} from "@openstatus/services/escalation";
import { afterAll, describe, expect, test, vi } from "vitest";

import { handleEscalationStaleRunsCron } from "../cron/escalation-stale";
import {
  type EscalationDeliveryHandlerDeps,
  type EscalationStepHandlerDeps,
  attachAlertEventHandler,
  attachEscalationHandlers,
  defaultEscalationDeliveryHandlerDeps,
  defaultEscalationStepHandlerDeps,
} from "./handlers";
import { defaultAlertEventHandlerDeps } from "./handlers/alert-event";
import { LANES, type Lane } from "./index";

const workspaceIds = new Set<number>();

function makeCtx(
  ws: typeof workspace.$inferSelect,
  userId: number,
): ServiceContext {
  return {
    workspace: selectWorkspaceSchema.parse(ws),
    actor: { type: "user", userId },
  };
}

async function createWs(tag: string) {
  const created = await createTestWorkspace({
    slug: `esc-wf-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  });
  workspaceIds.add(created.workspace.id);
  return created;
}

async function createChannel(
  workspaceId: number,
  provider: "slack" | "sms" | "webhook",
  name: string,
) {
  const [row] = await db
    .insert(notification)
    .values({
      workspaceId,
      provider,
      name,
      data: "{}",
    })
    .returning({ id: notification.id });
  return row?.id ?? 0;
}

function suiteStore(scopedWorkspaceIds?: readonly number[]): Store {
  const real = createStore(db);
  const scoped = () =>
    createStore(db, {
      workspaceIds: scopedWorkspaceIds
        ? [...scopedWorkspaceIds]
        : [...workspaceIds],
    });
  return {
    ...real,
    claim: (args) => scoped().claim(args),
    listExpired: (args) => scoped().listExpired(args),
  };
}

function setup(opts?: {
  workspaceIds?: readonly number[];
  send?: (ctx: EscalationNotificationContext) => Promise<void>;
  scheduleResolver?: ScheduleResolver;
  now?: () => Date;
  deliveryTimeoutMs?: number;
  smsBlockedOverride?: Map<number, boolean>;
  reportStepDead?: EscalationStepHandlerDeps["reportDead"];
  reportDeliveryDead?: EscalationDeliveryHandlerDeps["reportDead"];
}) {
  const sent: EscalationNotificationContext[] = [];
  const stepDeps: EscalationStepHandlerDeps = {
    ...defaultEscalationStepHandlerDeps,
    ...(opts?.scheduleResolver
      ? { scheduleResolver: opts.scheduleResolver }
      : {}),
    ...(opts?.now ? { now: opts.now } : {}),
    reportDead: opts?.reportStepDead ?? vi.fn(),
  };
  const deliveryDeps: EscalationDeliveryHandlerDeps = {
    ...defaultEscalationDeliveryHandlerDeps,
    loadBatch: async (args) => {
      const batch = await defaultEscalationDeliveryHandlerDeps.loadBatch(args);
      if (opts?.smsBlockedOverride) {
        return { ...batch, smsBlocked: opts.smsBlockedOverride };
      }
      return batch;
    },
    send: async (ctx) => {
      if (opts?.send) {
        await opts.send(ctx);
        return;
      }
      sent.push(ctx);
    },
    reportDead: opts?.reportDeliveryDead ?? vi.fn(),
  };

  const instance = createOutbox<Lane>({
    store: suiteStore(opts?.workspaceIds),
    lanes: LANES,
    random: () => 0,
  });
  attachAlertEventHandler(instance, {
    ...defaultAlertEventHandlerDeps,
    reportDead: vi.fn(),
  });
  attachEscalationHandlers(instance, {
    step: stepDeps,
    delivery: deliveryDeps,
    deliveryTimeoutMs: opts?.deliveryTimeoutMs ?? 500,
  });

  return { outbox: instance, sent };
}

async function drainUntilIdle(instance: ReturnType<typeof setup>["outbox"]) {
  for (let pass = 0; pass < 20; pass++) {
    const summary = await instance.drain();
    if (summary.claimed === 0) return;
  }
  throw new Error("outbox did not go idle");
}

afterAll(async () => {
  if (workspaceIds.size === 0) return;
  const ids = [...workspaceIds];
  await db
    .delete(outboxDeadLetter)
    .where(inArray(outboxDeadLetter.workspaceId, ids));
  await db.delete(outbox).where(inArray(outbox.workspaceId, ids));
  await db
    .delete(escalationRunEvent)
    .where(inArray(escalationRunEvent.workspaceId, ids));
  await db.delete(escalationRun).where(inArray(escalationRun.workspaceId, ids));
  await db.delete(alertEvent).where(inArray(alertEvent.workspaceId, ids));
  await db.delete(alert).where(inArray(alert.workspaceId, ids));
  await db.delete(alertSource).where(inArray(alertSource.workspaceId, ids));
  await db
    .delete(escalationPath)
    .where(inArray(escalationPath.workspaceId, ids));
  await db.delete(notification).where(inArray(notification.workspaceId, ids));
});

describe("escalation outbox runtime integration", () => {
  test("trigger -> notify -> wait -> live-state branch (immutable trigger.*) -> final notify delivers on completed", async () => {
    const { workspace: ws, user } = await createWs("happy");
    const ctx = makeCtx(ws, user.id);
    const ch1 = await createChannel(ws.id, "slack", "ops-l1");
    const ch2 = await createChannel(ws.id, "slack", "ops-l2");

    const def: EscalationPathDefinition = {
      schemaVersion: 1,
      timezone: "Europe/Paris",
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
          id: "notify-l1",
          type: "notify",
          targets: [{ type: "channel", notificationId: ch1 }],
          urgency: "high",
          message: "Initial={{trigger.severity}} Live={{severity}}",
        },
        { id: "wait-1", type: "wait", duration: "5m" },
        {
          id: "branch-live",
          type: "branch",
          cases: [
            {
              when: {
                type: "all",
                conditions: [
                  { type: "working_hours", workingHours: "biz" },
                  { type: "field", path: "severity", op: "eq", value: "major" },
                  {
                    type: "field",
                    path: "trigger.severity",
                    op: "eq",
                    value: "critical",
                  },
                ],
              },
              then: [
                {
                  id: "notify-l2",
                  type: "notify",
                  targets: [{ type: "channel", notificationId: ch2 }],
                  urgency: "low",
                  message: "Live={{severity}} Orig={{trigger.severity}}",
                },
                { id: "end-ok", type: "end", reason: "Escalated L2" },
              ],
            },
          ],
          else: [{ id: "end-else", type: "end", reason: "No match" }],
        },
      ],
    };

    const path = await createEscalationPath({
      ctx,
      input: { name: "Happy Path", slug: "happy-path", definition: def },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: {
        pathId: path.id,
        title: "API 5xx spike",
        severity: "critical",
        attributes: { env: "prod" },
      },
    });

    // Monday 10:00 CET (inside biz hours)
    const { outbox: runtime, sent } = setup({
      workspaceIds: [ws.id],
      now: () => new Date("2026-03-02T09:00:00.000Z"),
    });
    await drainUntilIdle(runtime);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.nodeId).toBe("notify-l1");
    expect(sent[0]?.message).toBe("Initial=critical Live=critical");

    // Mutate live state before step 1 fires (trigger.severity must stay "critical")
    await updateEscalationRunLiveState({
      ctx,
      input: { runId: run.id, severity: "major" },
    });

    // Make step 1 due now
    await db
      .update(outbox)
      .set({ nextAttemptAt: sql`unixepoch() - 1` })
      .where(
        and(
          eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
          eq(outbox.kind, escalationStep.kind),
          eq(outbox.deliveryStatus, "pending"),
        ),
      );

    await drainUntilIdle(runtime);

    // Final notify immediately before `end` MUST still deliver when status === "completed"
    expect(sent).toHaveLength(2);
    expect(sent[1]?.nodeId).toBe("notify-l2");
    expect(sent[1]?.message).toBe("Live=major Orig=critical");

    const updated = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, run.id))
      .get();
    expect(updated?.status).toBe("completed");
  });

  test("two notify steps in one tick both deliver with distinct intentIndex dedup keys", async () => {
    const { workspace: ws, user } = await createWs("multi");
    const ctx = makeCtx(ws, user.id);
    const ch = await createChannel(ws.id, "slack", "ops");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Multi Notify",
        slug: "multi-notify",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "n1",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "high",
              message: "First",
            },
            {
              id: "n2",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "low",
              message: "Second",
            },
          ],
        },
      },
    });
    await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Multi", severity: "critical" },
    });

    const { outbox: runtime, sent } = setup({ workspaceIds: [ws.id] });
    await drainUntilIdle(runtime);
    expect(sent.map((s) => s.message)).toEqual(["First", "Second"]);
  });

  test("ScheduleResolutionError retries via outbox while corrupted cursor commits failed with trace intact", async () => {
    const { workspace: ws, user } = await createWs("step-err");
    const ctx = makeCtx(ws, user.id);

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Schedule Error",
        slug: "schedule-error",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "b1",
              type: "branch",
              cases: [
                {
                  when: {
                    type: "schedule",
                    scheduleId: 7,
                    predicate: "has_oncall",
                  },
                  then: [{ id: "e1", type: "end", reason: "Matched" }],
                },
              ],
            },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Retry test", severity: "major" },
    });

    let calls = 0;
    const { outbox: runtime } = setup({
      workspaceIds: [ws.id],
      scheduleResolver: {
        async resolveSchedule() {
          calls += 1;
          if (calls === 1) throw new Error("temporary db timeout");
          return { onCallUserIds: [1], hasOverride: false };
        },
      },
    });

    await runtime.drain();
    expect(calls).toBe(1);
    const stillRunning = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, run.id))
      .get();
    expect(stillRunning?.status).toBe("running");

    // Make retry due now
    await db
      .update(outbox)
      .set({ nextAttemptAt: sql`unixepoch() - 1` })
      .where(
        and(
          eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
          eq(outbox.deliveryStatus, "pending"),
        ),
      );
    await drainUntilIdle(runtime);
    expect(calls).toBe(2);
    const done = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, run.id))
      .get();
    expect(done?.status).toBe("completed");

    // Structural failure: corrupted cursor commits failed with trace
    const { run: corruptRun } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Corrupt", severity: "major" },
    });
    await db
      .update(escalationRun)
      .set({
        state: {
          frames: [
            {
              kind: "repeat",
              ownerStepId: "missing-step",
              iteration: 0,
              nextIndex: 0,
            },
          ],
          totalStepsExecuted: 0,
        },
      })
      .where(eq(escalationRun.id, corruptRun.id));
    await drainUntilIdle(runtime);

    const corruptAfter = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, corruptRun.id))
      .get();
    expect(corruptAfter?.status).toBe("failed");
    const corruptEvents = await listEscalationRunEvents({
      ctx,
      input: { runId: corruptRun.id },
    });
    expect(corruptEvents.at(-1)?.type).toBe("failed");
  });

  test("delivery classification (permanent dead vs transient retry vs timeout) and fail-open path advancement", async () => {
    const { workspace: ws, user } = await createWs("classify");
    const ctx = makeCtx(ws, user.id);
    const chPerm = await createChannel(ws.id, "webhook", "deleted-hook");
    const chTrans = await createChannel(ws.id, "webhook", "flaky-hook");
    const chSlow = await createChannel(ws.id, "webhook", "slow-hook");
    const chOk = await createChannel(ws.id, "slack", "healthy");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Classify Path",
        slug: "classify-path",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "n-perm",
              type: "notify",
              targets: [
                { type: "channel", notificationId: chPerm },
                { type: "channel", notificationId: chTrans },
                { type: "channel", notificationId: chSlow },
              ],
              urgency: "high",
            },
            {
              id: "n-ok",
              type: "notify",
              targets: [{ type: "channel", notificationId: chOk }],
              urgency: "low",
            },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Fail open", severity: "critical" },
    });

    const attempts = new Map<number, number>();
    const { outbox: runtime } = setup({
      workspaceIds: [ws.id],
      deliveryTimeoutMs: 60,
      send: async (sendCtx) => {
        const count = (attempts.get(sendCtx.notification.id) ?? 0) + 1;
        attempts.set(sendCtx.notification.id, count);

        if (sendCtx.notification.id === chPerm) {
          throw new Error("HTTP 410 Gone");
        }
        if (sendCtx.notification.id === chTrans && count === 1) {
          throw new Error("HTTP 503 Service Unavailable");
        }
        if (sendCtx.notification.id === chSlow && count === 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      },
    });

    await runtime.drain("escalations");
    await runtime.drain("escalation_deliveries");

    const eventsAfterFirst = await listEscalationRunEvents({
      ctx,
      input: { runId: run.id },
    });
    // Permanent 410 dead-lettered immediately -> delivery_failed recorded once
    expect(
      eventsAfterFirst.filter(
        (e) => e.type === "delivery_failed" && e.nodeId === "n-perm",
      ),
    ).toHaveLength(1);
    // Transient 503 and timeout did NOT write noisy delivery_failed while retrying
    expect(attempts.get(chTrans)).toBe(1);
    expect(attempts.get(chSlow)).toBe(1);
    // Healthy channel still delivered (fail-open!)
    expect(
      eventsAfterFirst.some(
        (e) => e.type === "delivery_succeeded" && e.nodeId === "n-ok",
      ),
    ).toBe(true);

    // Retry transient + slow now
    await db
      .update(outbox)
      .set({ nextAttemptAt: sql`unixepoch() - 1` })
      .where(
        and(
          eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
          eq(outbox.deliveryStatus, "pending"),
        ),
      );
    await drainUntilIdle(runtime);

    expect(attempts.get(chTrans)).toBe(2);
    expect(attempts.get(chSlow)).toBe(2);
    expect(attempts.get(chPerm)).toBe(1); // never retried!
  });

  test("repeat stops on acknowledge, canceling pending wait and unsent deliveries", async () => {
    const { workspace: ws, user } = await createWs("ack-cancel");
    const ctx = makeCtx(ws, user.id);
    const ch = await createChannel(ws.id, "slack", "ops");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Repeat Path",
        slug: "repeat-path",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "rep",
              type: "repeat",
              maxIterations: 3,
              steps: [
                {
                  id: "n-rep",
                  type: "notify",
                  targets: [{ type: "channel", notificationId: ch }],
                  urgency: "high",
                },
                { id: "w-rep", type: "wait", duration: "10m" },
              ],
            },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Repeat", severity: "critical" },
    });

    const { outbox: runtime, sent } = setup({ workspaceIds: [ws.id] });
    await drainUntilIdle(runtime);
    expect(sent).toHaveLength(1);

    await acknowledgeEscalationRun({ ctx, input: { runId: run.id } });
    const pending = await db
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
  });

  test("dead-lettered step marks run failed and handleEscalationStaleRunsCron recovers orphans", async () => {
    const { workspace: ws, user } = await createWs("dead-stale");
    const ctx = makeCtx(ws, user.id);
    const ch = await createChannel(ws.id, "slack", "ops");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Dead Path",
        slug: "dead-path",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "high",
            },
          ],
        },
      },
    });

    // Dead-lettered step row
    const { run: deadRun } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Dead step", severity: "critical" },
    });
    await db
      .update(outbox)
      .set({ deadlineAt: sql`unixepoch() - 600` })
      .where(
        and(
          eq(outbox.kind, escalationStep.kind),
          eq(outbox.dedupKey, escalationStepDedupKey(deadRun.id, 0)),
        ),
      );
    const { outbox: runtime } = setup({ workspaceIds: [ws.id] });
    expect(await runtime.sweepExpired()).toEqual({ deadLettered: 1 });

    const deadAfter = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, deadRun.id))
      .get();
    expect(deadAfter?.status).toBe("failed");

    // Stale orphan run recovered by cron
    const { run: staleRun } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Orphan", severity: "major" },
    });
    const oldDate = new Date(
      Date.now() - (ESCALATION_STEP_DEADLINE_SECONDS + 300) * 1000,
    );
    await db
      .update(escalationRun)
      .set({ createdAt: oldDate, nextStepAt: oldDate })
      .where(eq(escalationRun.id, staleRun.id));
    // Real dead-lettering removes the row from `outbox`.
    await db
      .delete(outbox)
      .where(
        and(
          eq(outbox.kind, escalationStep.kind),
          eq(outbox.dedupKey, escalationStepDedupKey(staleRun.id, 0)),
        ),
      );

    await handleEscalationStaleRunsCron();
    const staleAfter = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.id, staleRun.id))
      .get();
    expect(staleAfter?.status).toBe("failed");
  });

  test("SQLite rowid-reuse workspace guard and SMS quota skip record delivery_skipped", async () => {
    const { workspace: ws, user } = await createWs("guards");
    const { workspace: otherWs } = await createWs("guards-other");
    const ctx = makeCtx(ws, user.id);
    const otherChannel = await createChannel(otherWs.id, "slack", "wrong-ws");
    const smsChannel = await createChannel(ws.id, "sms", "oncall-sms");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Guards",
        slug: "guards",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "n-sms",
              type: "notify",
              targets: [{ type: "channel", notificationId: smsChannel }],
              urgency: "high",
            },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Guard check", severity: "critical" },
    });

    // Manually enqueue a delivery referencing another workspace's channel ID
    await db.insert(outbox).values({
      kind: escalationDelivery.kind,
      dedupKey: `escalation_delivery:${run.id}:99:0:0`,
      subjectKey: escalationRunSubjectKey(run.id),
      orderingKey: null,
      workspaceId: ws.id,
      payload: {
        runId: run.id,
        workspaceId: ws.id,
        stepSeq: 99,
        intentIndex: 0,
        nodeId: "rowid-mismatch",
        targetIndex: 0,
        target: { type: "channel", notificationId: otherChannel },
        urgency: "high",
        title: "Should skip",
        summary: null,
        message: "Should skip",
        severity: "critical",
        pathName: "Guards",
        stepLabel: null,
        triggeredAt: new Date().toISOString(),
      },
      nextAttemptAt: sql`unixepoch() - 1`,
      deadlineAt: sql`unixepoch() + 300`,
      createdAt: sql`unixepoch()`,
    });

    const { outbox: runtime, sent } = setup({
      workspaceIds: [ws.id],
      smsBlockedOverride: new Map([[ws.id, true]]),
    });
    await drainUntilIdle(runtime);

    expect(sent).toHaveLength(0);
    const events = await listEscalationRunEvents({
      ctx,
      input: { runId: run.id },
    });
    const skipped = events.filter((e) => e.type === "delivery_skipped");
    expect(skipped.some((e) => e.nodeId === "rowid-mismatch")).toBe(true);
    expect(skipped.some((e) => e.nodeId === "n-sms")).toBe(true);
  });

  test("skips deleted run without FK error and classifies structured Resend-style 422 as permanent dead", async () => {
    const { workspace: ws, user } = await createWs("missing-resend");
    const ctx = makeCtx(ws, user.id);
    const emailChannel = await createChannel(ws.id, "webhook", "email-like");

    const path = await createEscalationPath({
      ctx,
      input: {
        name: "Missing & Structured",
        slug: "missing-structured",
        definition: {
          schemaVersion: 1,
          steps: [
            {
              id: "n-422",
              type: "notify",
              targets: [{ type: "channel", notificationId: emailChannel }],
              urgency: "high",
            },
          ],
        },
      },
    });
    const { run } = await triggerEscalation({
      ctx,
      input: { pathId: path.id, title: "Resend 422", severity: "critical" },
    });

    // Delivery pointing at a deleted/missing runId must skip without FK error.
    const missingRunId = 999_999_999;
    await db.insert(outbox).values({
      kind: escalationDelivery.kind,
      dedupKey: `escalation_delivery:${missingRunId}:0:0:0`,
      subjectKey: escalationRunSubjectKey(missingRunId),
      orderingKey: null,
      workspaceId: ws.id,
      payload: {
        runId: missingRunId,
        workspaceId: ws.id,
        stepSeq: 0,
        intentIndex: 0,
        nodeId: "deleted-run",
        targetIndex: 0,
        target: { type: "channel", notificationId: emailChannel },
        urgency: "high",
        title: "Missing run",
        summary: null,
        message: "Missing run",
        severity: "critical",
        pathName: "Missing & Structured",
        stepLabel: null,
        triggeredAt: new Date().toISOString(),
      },
      nextAttemptAt: sql`unixepoch() - 1`,
      deadlineAt: sql`unixepoch() + 300`,
      createdAt: sql`unixepoch()`,
    });

    const { outbox: runtime } = setup({
      workspaceIds: [ws.id],
      send: async () => {
        throw { statusCode: 422, message: "Invalid email recipient" };
      },
    });
    await runtime.drain("escalations");
    await runtime.drain("escalation_deliveries");

    const events = await listEscalationRunEvents({
      ctx,
      input: { runId: run.id },
    });
    const failed = events.filter((e) => e.type === "delivery_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]?.summary).toContain("Invalid email recipient");
    expect(failed[0]?.summary).not.toContain("[object Object]");
  });

  test("inbound alert event -> ingest -> escalations fan-out -> source.* template hydration -> repeat upgrade late-trigger -> resolve cancels pending step", async () => {
    const { workspace: ws, user } = await createWs("alert-e2e");
    const ctx = makeCtx(ws, user.id);
    const ch = await createChannel(ws.id, "slack", "ops-alerts");

    const createdSource = await createAlertSource({
      ctx,
      input: { name: "Datadog Prod", kind: "webhook" },
    });
    const source = await updateAlertSource({
      ctx,
      input: {
        id: createdSource.id,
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

    const criticalPath = await createEscalationPath({
      ctx,
      input: {
        name: "Critical Prod",
        slug: "critical-prod",
        definition: {
          schemaVersion: 1,
          triggers: [
            {
              id: "dd-crit",
              type: "alert_source",
              sourceIds: [source.id],
              where: {
                type: "all",
                conditions: [
                  {
                    type: "field",
                    op: "eq",
                    path: "severity",
                    value: "critical",
                  },
                  {
                    type: "field",
                    op: "eq",
                    path: "attributes.env",
                    value: "prod",
                  },
                ],
              },
            },
          ],
          steps: [
            {
              id: "notify-1",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "high",
              message: "[{{source.kind}}] {{title}} ({{source.triggerId}})",
            },
            { id: "wait-1", type: "wait", duration: "10m" },
            {
              id: "notify-2",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "high",
            },
          ],
        },
      },
    });

    const allPath = await createEscalationPath({
      ctx,
      input: {
        name: "All Alerts",
        slug: "all-alerts",
        definition: {
          schemaVersion: 1,
          triggers: [
            {
              id: "all-sev",
              type: "alert_source",
              sourceIds: [source.id],
            },
          ],
          steps: [
            {
              id: "notify-1",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "low",
              message: "Any: {{title}} from {{source.name}}",
            },
            { id: "wait-1", type: "wait", duration: "10m" },
            {
              id: "notify-2",
              type: "notify",
              targets: [{ type: "channel", notificationId: ch }],
              urgency: "low",
            },
          ],
        },
      },
    });

    const { outbox: runtime, sent } = setup({ workspaceIds: [ws.id] });
    const sendWebhook = async (payload: Record<string, unknown>) => {
      const received = await receiveAlertEvent({
        kind: source.kind,
        token: source.token,
        headers: { "Content-Type": "application/json" },
        rawBody: JSON.stringify(payload),
      });
      if (received.kind !== "accepted") {
        throw new Error(`Expected accepted, got ${received.kind}`);
      }
      return received;
    };

    await sendWebhook({
      action: "trigger",
      dedupKey: "k-1",
      title: "DB lag",
      severity: "minor",
      labels: { env: "prod" },
      sourceUrl: "https://dd.example/1",
    });
    await drainUntilIdle(runtime);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.pathName).toBe(allPath.name);
    expect(sent[0]?.message).toBe("Any: DB lag from Datadog Prod");

    const runsAfterMinor = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.workspaceId, ws.id))
      .all();
    expect(
      runsAfterMinor.filter((r) => r.pathId === criticalPath.id),
    ).toHaveLength(0);

    await sendWebhook({
      action: "trigger",
      dedupKey: "k-1",
      title: "DB lag",
      severity: "critical",
      labels: { env: "prod" },
      sourceUrl: "https://dd.example/1",
    });
    await drainUntilIdle(runtime);

    expect(sent).toHaveLength(2);
    expect(sent[1]?.pathName).toBe(criticalPath.name);
    expect(sent[1]?.message).toBe("[webhook] DB lag (dd-crit)");

    await sendWebhook({
      action: "resolve",
      dedupKey: "k-1",
      title: "DB lag",
      severity: "critical",
    });
    await drainUntilIdle(runtime);

    const runsAfterResolve = await db
      .select()
      .from(escalationRun)
      .where(eq(escalationRun.workspaceId, ws.id))
      .all();
    expect(runsAfterResolve).toHaveLength(2);
    for (const run of runsAfterResolve) {
      expect(run.status).toBe("resolved");
      expect(run.nextStepAt).toBeNull();
    }

    const pendingSteps = await db
      .select()
      .from(outbox)
      .where(
        and(
          eq(outbox.workspaceId, ws.id),
          eq(outbox.kind, escalationStep.kind),
          eq(outbox.deliveryStatus, "pending"),
        ),
      )
      .all();
    expect(pendingSteps).toHaveLength(0);
  });
});
