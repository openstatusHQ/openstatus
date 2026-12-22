import { db, eq } from "@openstatus/db";
import {
  alert,
  alertEvent,
  alertSource,
  outbox,
  outboxDeadLetter,
  selectWorkspaceSchema,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { createOutbox, createStore } from "@openstatus/outbox";
import type { ServiceContext } from "@openstatus/services";
import {
  createAlertSource,
  markAlertEventFailed,
  processAlertEvent,
  receiveAlertEvent,
  replayAlertEvent,
  updateAlertSource,
} from "@openstatus/services/alert";
import { alertEventDedupKey } from "@openstatus/services/alert/kinds";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  type AlertEventHandlerDeps,
  attachAlertEventHandler,
} from "./handlers";
import { LANES, type Lane } from "./index";

// From the ingest write to the alert row on a real database: the service
// writes the event and its outbox row as the route does, and a real outbox
// over the real store claims and processes it.

let ctx: ServiceContext;

beforeAll(async () => {
  const { workspace, user } = await createTestWorkspace();
  ctx = {
    workspace: selectWorkspaceSchema.parse(workspace),
    actor: { type: "user", userId: user.id },
  };
});

afterAll(async () => {
  const workspaceId = ctx.workspace.id;
  await db.delete(outbox).where(eq(outbox.workspaceId, workspaceId));
  await db
    .delete(outboxDeadLetter)
    .where(eq(outboxDeadLetter.workspaceId, workspaceId));
  await db.delete(alert).where(eq(alert.workspaceId, workspaceId));
  await db.delete(alertEvent).where(eq(alertEvent.workspaceId, workspaceId));
  await db.delete(alertSource).where(eq(alertSource.workspaceId, workspaceId));
});

function outboxFor(deps: Partial<AlertEventHandlerDeps> = {}) {
  const instance = createOutbox<Lane>({
    store: createStore(db, { workspaceIds: [ctx.workspace.id] }),
    lanes: LANES,
  });
  attachAlertEventHandler(instance, {
    process: processAlertEvent,
    markFailed: markAlertEventFailed,
    reportDead: () => {},
    ...deps,
  });
  return instance;
}

async function drainUntilIdle() {
  const instance = outboxFor();
  for (let pass = 0; pass < 20; pass++) {
    const summary = await instance.drain();
    if (summary.claimed === 0) return;
  }
  throw new Error("outbox did not go idle");
}

async function send(token: string, body: Record<string, unknown>) {
  const received = await receiveAlertEvent({
    kind: "webhook",
    token,
    headers: { "content-type": "application/json" },
    rawBody: JSON.stringify(body),
  });
  if (received.kind !== "accepted") throw new Error(received.kind);
  return received.eventId;
}

describe("alert events through the outbox", () => {
  test("a trigger opens an alert and its resolve resolves it", async () => {
    const created = await createAlertSource({
      ctx,
      input: { name: "hook", kind: "webhook" },
    });
    const source = await updateAlertSource({
      ctx,
      input: {
        id: created.id,
        mapping: {
          fields: {
            action: { path: "body.action" },
            dedupKey: { path: "body.dedupKey" },
            title: { path: "body.title" },
            severity: { path: "body.severity" },
          },
        },
      },
    });
    const token = created.token;
    const signal = { dedupKey: "k1", title: "Disk full", severity: "major" };

    const triggered = await send(token, { action: "trigger", ...signal });
    await drainUntilIdle();

    const [opened, ...rest] = await db
      .select()
      .from(alert)
      .where(eq(alert.sourceId, source.id))
      .all();
    expect(rest).toHaveLength(0);
    expect(opened).toMatchObject({
      dedupKey: "k1",
      title: "Disk full",
      severity: "major",
      status: "firing",
      firstEventId: triggered,
    });
    expect(
      await db
        .select({ status: alertEvent.status })
        .from(alertEvent)
        .where(eq(alertEvent.id, triggered))
        .get(),
    ).toEqual({ status: "processed" });

    const resolved = await send(token, { action: "resolve", ...signal });
    await drainUntilIdle();

    expect(
      await db.select().from(alert).where(eq(alert.sourceId, source.id)).all(),
    ).toEqual([
      expect.objectContaining({
        id: opened?.id,
        status: "resolved",
        resolvedAt: expect.any(Date),
        lastEventId: resolved,
      }),
    ]);
  });

  test("a replayed event is processed through the outbox", async () => {
    const source = await createAlertSource({
      ctx,
      input: { name: "hook", kind: "webhook" },
    });
    const failed = await send(source.token, { id: "k2", title: "Disk full" });
    await drainUntilIdle();
    await updateAlertSource({
      ctx,
      input: {
        id: source.id,
        mapping: {
          fields: {
            dedupKey: { path: "body.id" },
            action: { value: "trigger" },
            title: { path: "body.title" },
          },
        },
      },
    });

    const replayed = await replayAlertEvent({ ctx, input: { id: failed } });
    await drainUntilIdle();

    expect(
      await db
        .select({ status: alertEvent.status })
        .from(alertEvent)
        .where(eq(alertEvent.id, replayed.id))
        .get(),
    ).toEqual({ status: "processed" });
    expect(
      await db.select().from(alert).where(eq(alert.sourceId, source.id)).all(),
    ).toEqual([
      expect.objectContaining({
        dedupKey: "k2",
        status: "firing",
        firstEventId: replayed.id,
      }),
    ]);
  });

  test("a dead-lettered event fails", async () => {
    const source = await createAlertSource({
      ctx,
      input: { name: "dying", kind: "webhook" },
    });
    const eventId = await send(source.token, {
      action: "trigger",
      dedupKey: "k3",
      title: "Queue stuck",
    });
    await db
      .update(outbox)
      .set({ deadlineAt: Math.floor(Date.now() / 1000) - 86_400 })
      .where(eq(outbox.dedupKey, alertEventDedupKey(eventId)));

    const summary = await outboxFor().sweepExpired();

    expect(summary.deadLettered).toBeGreaterThanOrEqual(1);
    expect(
      await db
        .select({ status: alertEvent.status, error: alertEvent.error })
        .from(alertEvent)
        .where(eq(alertEvent.id, eventId))
        .get(),
    ).toEqual({ status: "failed", error: "Processing failed repeatedly." });
  });
});
