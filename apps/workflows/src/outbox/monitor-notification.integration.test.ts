import { and, db, eq, like } from "@openstatus/db";
import {
  auditLog,
  monitor,
  notification,
  notificationOutbox,
  notificationTrigger,
  notificationsToMonitors,
  outbox,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createNotification,
  createTestWorkspace,
  linkNotificationToMonitor,
} from "@openstatus/db/src/test/factories";
import { type Store, createOutbox, createStore } from "@openstatus/outbox";
import {
  monitorNotification,
  monitorNotificationOrderingKey,
  monitorSubjectKey,
  oldestPendingInGenericOutbox,
  oldestPendingInLegacyOutbox,
} from "@openstatus/services/notification";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { applyStatusTransition, outboxTargetOf } from "../checker/transition";
import {
  type MonitorNotificationHandlerDeps,
  attachMonitorNotificationHandler,
} from "./handlers";
import { defaultMonitorNotificationHandlerDeps } from "./handlers/monitor-notification";
import { LANES, type Lane } from "./index";

// From the status transition to the provider call on a real database: the
// transition writes the row, a real outbox over the real store claims it, the
// real loader reads it, and only the send and the audit event are fakes.

// Resolved once for the file: the transition reads the flag from the env.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "monitor-outbox";

const DEADLINE_SECONDS = 300;
/** A rescheduled row is not due again while this file runs. */
const AHEAD_SECONDS = 600;

let workspaceId: number;

/** The real store, limited to this suite's workspace; others' rows are handed back. */
function suiteStore(): Store {
  const real = createStore(db);
  return {
    ...real,
    async claim(args) {
      const rows = await real.claim(args);
      const foreign = rows.filter((row) => row.workspaceId !== workspaceId);
      if (foreign.length > 0) {
        await real.release(
          foreign.map((row) => row.id),
          args.workerId,
        );
      }
      return rows.filter((row) => row.workspaceId === workspaceId);
    },
    reschedule(entries, workerId) {
      return real.reschedule(
        entries.map((entry) => ({
          ...entry,
          delaySeconds: entry.delaySeconds + AHEAD_SECONDS,
        })),
        workerId,
      );
    },
  };
}

function setup(over: Partial<MonitorNotificationHandlerDeps> = {}) {
  const deps: MonitorNotificationHandlerDeps = {
    ...defaultMonitorNotificationHandlerDeps,
    send: vi.fn(async () => {}),
    publishSent: vi.fn(async () => {}),
    reportDead: vi.fn(),
    ...over,
  };
  const instance = createOutbox<Lane>({ store: suiteStore(), lanes: LANES });
  attachMonitorNotificationHandler(instance, deps);
  return { deps, instance };
}

async function makeMonitor() {
  const row = await createMonitor(workspaceId, {
    regions: "ams",
    active: true,
  });
  const channel = await createNotification(workspaceId);
  await linkNotificationToMonitor(channel.id, row.id);
  return { monitorId: row.id, notificationId: channel.id };
}

function transition(
  monitorId: number,
  status: "error" | "active",
  cronTimestamp: number,
) {
  return applyStatusTransition({
    monitorId,
    region: "ams",
    status,
    cronTimestamp,
    statusCode: status === "error" ? 500 : 200,
    message: status === "error" ? "boom" : undefined,
    deadlineSeconds: DEADLINE_SECONDS,
  });
}

function insertLegacyRow(args: {
  monitorId: number;
  notificationId: number;
  cronTimestamp: number;
  expired?: boolean;
}) {
  const { expired, ...row } = args;
  const now = Math.floor(Date.now() / 1000) - (expired ? 3600 : 0);
  return db
    .insert(notificationOutbox)
    .values({
      ...row,
      dedupKey: `${args.cronTimestamp}:${args.monitorId}:error:${args.notificationId}`,
      workspaceId,
      provider: "email",
      eventType: "alert",
      fromStatus: "active",
      toStatus: "error",
      payload: { regions: ["ams"] },
      nextAttemptAt: now,
      deadlineAt: now + DEADLINE_SECONDS,
      createdAt: now,
    })
    .run();
}

function genericRows(monitorId: number) {
  return db
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, monitorSubjectKey(monitorId)))
    .orderBy(outbox.id)
    .all();
}

beforeAll(async () => {
  const { workspace } = await createTestWorkspace();
  workspaceId = workspace.id;
});

// each test drains only the rows it wrote
beforeEach(async () => {
  await db.delete(outbox).where(eq(outbox.workspaceId, workspaceId)).run();
});

afterAll(async () => {
  // assigning undefined would store the string "undefined"
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
  await db.delete(outbox).where(eq(outbox.workspaceId, workspaceId)).run();
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId)).run();
  await db.delete(monitor).where(eq(monitor.workspaceId, workspaceId)).run();
  await db
    .delete(notification)
    .where(eq(notification.workspaceId, workspaceId))
    .run();
});

describe("monitor alerts on the generic outbox", () => {
  test("the flag decides the store", () => {
    expect(outboxTargetOf(workspaceId)).toBe("generic");
    expect(outboxTargetOf(null)).toBe("legacy");
  });

  test("a transition writes one generic row per channel and none in the old table", async () => {
    const { monitorId, notificationId } = await makeMonitor();
    const cronTimestamp = Date.now();

    const result = await transition(monitorId, "error", cronTimestamp);

    expect(result).toMatchObject({
      kind: "evaluated",
      transitioned: true,
      outboxTarget: "generic",
    });
    if (result.kind !== "evaluated") return;
    const rows = await genericRows(monitorId);
    expect(rows).toHaveLength(1);
    expect(result.outboxRows).toEqual([
      { id: rows[0].id, notificationId, provider: "email" },
    ]);
    expect(result.incidentId).not.toBeNull();
    expect(rows[0]).toMatchObject({
      kind: monitorNotification.kind,
      dedupKey: `monitor:${cronTimestamp}:${monitorId}:error:${notificationId}`,
      // the SQL builds this key by prefix; it must match the helper the guards use
      orderingKey: monitorNotificationOrderingKey(monitorId, notificationId),
      workspaceId,
      deliveryStatus: "pending",
    });
    expect(rows[0].deadlineAt - rows[0].createdAt).toBe(DEADLINE_SECONDS);
    expect(monitorNotification.payload.parse(rows[0].payload)).toEqual({
      monitorId,
      notificationId,
      incidentId: result.incidentId,
      provider: "email",
      eventType: "alert",
      fromStatus: "active",
      toStatus: "error",
      cronTimestamp,
      regions: ["ams"],
      statusCode: 500,
      message: "boom",
      latency: null,
    });
    const legacy = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(legacy).toEqual([]);
  });

  test("the drain sends it, settles it and writes the trigger row", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    const cronTimestamp = Date.now();
    await transition(monitorId, "error", cronTimestamp);

    const summary = await instance.drain("alerts");

    expect(summary).toMatchObject({ delivered: 1, retried: 0, dead: 0 });
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.send).mock.calls[0][0]).toMatchObject({
      monitor: { id: monitorId },
      notification: { id: notificationId },
      incident: { monitorId },
      row: { payload: { eventType: "alert", cronTimestamp } },
    });
    expect(deps.publishSent).toHaveBeenCalledTimes(1);
    const [row] = await genericRows(monitorId);
    expect(row).toMatchObject({
      deliveryStatus: "settled",
      outcome: "delivered",
    });
    const triggers = await db
      .select()
      .from(notificationTrigger)
      .where(eq(notificationTrigger.monitorId, monitorId))
      .all();
    expect(triggers).toMatchObject([{ notificationId, cronTimestamp }]);
  });

  test("a failed alert holds its recovery back", async () => {
    const send = vi.fn(async () => {
      throw new Error("provider down");
    });
    const { instance } = setup({ send });
    const { monitorId } = await makeMonitor();
    const t = Date.now();
    await transition(monitorId, "error", t);
    await transition(monitorId, "active", t + 60_000);

    const summary = await instance.drain("alerts");

    // the recovery shares the alert's ordering key and is not claimed
    expect(summary).toMatchObject({ claimed: 1, retried: 1, delivered: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    const rows = await genericRows(monitorId);
    expect(rows.map((row) => row.deliveryStatus)).toEqual([
      "pending",
      "pending",
    ]);
    expect(rows[1].attempts).toBe(0);
  });

  test("a deleted channel is skipped, not sent", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    await transition(monitorId, "error", Date.now());
    await db
      .delete(notification)
      .where(eq(notification.id, notificationId))
      .run();

    const summary = await instance.drain("alerts");

    expect(summary).toMatchObject({ skipped: 1, delivered: 0 });
    expect(deps.send).not.toHaveBeenCalled();
    const [row] = await genericRows(monitorId);
    expect(row).toMatchObject({
      outcome: "skipped",
      lastError: "monitor or notification no longer exists",
    });
  });

  test("a channel detached from the monitor is skipped", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    await transition(monitorId, "error", Date.now());
    await db
      .delete(notificationsToMonitors)
      .where(
        and(
          eq(notificationsToMonitors.monitorId, monitorId),
          eq(notificationsToMonitors.notificationId, notificationId),
        ),
      )
      .run();

    const summary = await instance.drain("alerts");

    expect(summary).toMatchObject({ skipped: 1, delivered: 0 });
    expect(deps.send).not.toHaveBeenCalled();
  });

  test("does not wait for an expired row in the old table", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    const t = Date.now();
    await insertLegacyRow({
      monitorId,
      notificationId,
      cronTimestamp: t - 3_600_000,
      expired: true,
    });
    await transition(monitorId, "error", t);

    const summary = await instance.drain("alerts");

    expect(summary).toMatchObject({ delivered: 1, retried: 0 });
    expect(deps.send).toHaveBeenCalledTimes(1);
    await db
      .delete(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .run();
  });

  test("does not wait for a newer row in the old table", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    const t = Date.now();
    await transition(monitorId, "error", t);
    // the workspace moved back: its recovery went to the old table
    await insertLegacyRow({
      monitorId,
      notificationId,
      cronTimestamp: t + 60_000,
    });

    const summary = await instance.drain("alerts");

    expect(summary).toMatchObject({ delivered: 1, retried: 0 });
    expect(deps.send).toHaveBeenCalledTimes(1);
    // and the old drainer's guard sees the generic row as the older one
    const pending = await oldestPendingInGenericOutbox([
      { monitorId, notificationId },
    ]);
    expect(pending.size).toBe(0);
    await db
      .delete(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .run();
  });

  test("waits while the channel has a pending row in the old table", async () => {
    const { deps, instance } = setup();
    const { monitorId, notificationId } = await makeMonitor();
    const t = Date.now();
    // the alert was written before the workspace moved
    await insertLegacyRow({ monitorId, notificationId, cronTimestamp: t });
    await db
      .update(monitor)
      .set({ status: "error" })
      .where(eq(monitor.id, monitorId))
      .run();
    await transition(monitorId, "active", t + 60_000);

    const held = await instance.drain("alerts");

    expect(held).toMatchObject({ retried: 1, delivered: 0 });
    expect(deps.send).not.toHaveBeenCalled();
    const [row] = await genericRows(monitorId);
    expect(row.lastError).toContain("notification_outbox");
    const oldest = await oldestPendingInLegacyOutbox([
      { monitorId, notificationId },
    ]);
    expect(oldest.get(`${monitorId}:${notificationId}`)).toBe(t);

    await db
      .delete(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.monitorId, monitorId),
          like(notificationOutbox.dedupKey, `${t}:%`),
        ),
      )
      .run();
  });
});
