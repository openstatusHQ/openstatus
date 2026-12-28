import { db, eq } from "@openstatus/db";
import {
  monitor,
  monitorTransition,
  notification,
  notificationOutbox,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createNotification,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  type WorkspaceFixture,
  createWorkspaceFixture,
} from "../../../test/helpers";
import { pruneNotificationOutbox } from "../index.ts";

let fixture: WorkspaceFixture;

beforeAll(async () => {
  fixture = await createWorkspaceFixture();
});

afterAll(async () => {
  const workspaceId = fixture.workspace.id;
  await db.delete(monitor).where(eq(monitor.workspaceId, workspaceId)).run();
  await db
    .delete(notification)
    .where(eq(notification.workspaceId, workspaceId))
    .run();
});

function outboxRow(args: {
  monitorId: number;
  notificationId: number;
  cronTimestamp: number;
  createdAt: number;
}) {
  return {
    ...args,
    dedupKey: `test-${crypto.randomUUID()}`,
    provider: "email" as const,
    eventType: "alert" as const,
    fromStatus: "active" as const,
    toStatus: "error" as const,
    payload: { regions: ["ams"] },
    nextAttemptAt: args.createdAt,
    deadlineAt: args.createdAt,
  };
}

async function pair() {
  const m = await createMonitor(fixture.workspace.id);
  const n = await createNotification(fixture.workspace.id);
  return { monitorId: m.id, notificationId: n.id };
}

describe("pruneNotificationOutbox", () => {
  test("deletes only rows created before each cutoff", async () => {
    const p = await pair();
    // epoch-adjacent timestamps: no real row is this old
    await db
      .insert(notificationOutbox)
      .values([
        outboxRow({ ...p, cronTimestamp: 1, createdAt: 10 }),
        outboxRow({ ...p, cronTimestamp: 2, createdAt: 30 }),
      ])
      .run();
    const transition = {
      monitorId: p.monitorId,
      region: "ams",
      fromStatus: "active" as const,
      toStatus: "error" as const,
      quorumCount: 1,
      regionCount: 1,
      transitioned: true,
    };
    await db
      .insert(monitorTransition)
      .values([
        { ...transition, cronTimestamp: 1, createdAt: 10 },
        { ...transition, cronTimestamp: 2, createdAt: 50 },
      ])
      .run();

    const result = await pruneNotificationOutbox({
      outboxCutoff: 20,
      decisionCutoff: 40,
    });
    expect(result.outboxDeleted).toBeGreaterThanOrEqual(1);
    expect(result.decisionsDeleted).toBeGreaterThanOrEqual(1);

    const outbox = await db
      .select({ createdAt: notificationOutbox.createdAt })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, p.monitorId))
      .all();
    expect(outbox).toEqual([{ createdAt: 30 }]);
    const decisions = await db
      .select({ createdAt: monitorTransition.createdAt })
      .from(monitorTransition)
      .where(eq(monitorTransition.monitorId, p.monitorId))
      .all();
    expect(decisions).toEqual([{ createdAt: 50 }]);
  });
});
