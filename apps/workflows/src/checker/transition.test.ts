import { and, count, db, eq, isNull } from "@openstatus/db";
import {
  auditLog,
  monitorTransition,
  notificationOutbox,
  monitorIncidentTable,
  monitor,
  monitorStatusTable,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createNotification,
  createTestWorkspace,
  linkNotificationToMonitor,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { drainOutbox } from "./outbox";
import {
  applyStatusTransition,
  evaluateTransition,
  isStaleCheck,
} from "./transition";

const REGIONS = ["ams", "arn", "atl", "bog", "bom", "bos"] as const;
const DEADLINE_SECONDS = 300;

let workspaceId: number;

beforeAll(async () => {
  const { workspace } = await createTestWorkspace();
  workspaceId = workspace.id;
});

afterAll(async () => {
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId)).run();
  await db.delete(monitor).where(eq(monitor.workspaceId, workspaceId)).run();
});

async function makeMonitor(regionCount: number, withNotification = true) {
  const regions = REGIONS.slice(0, regionCount);
  const row = await createMonitor(workspaceId, {
    regions: regions.join(","),
    active: true,
  });
  if (withNotification) {
    const notif = await createNotification(workspaceId);
    await linkNotificationToMonitor(notif.id, row.id);
  }
  return { monitorId: row.id, regions };
}

async function seedRegionStatus(
  monitorId: number,
  regions: readonly string[],
  status: "active" | "error" | "degraded",
) {
  if (regions.length === 0) return;
  await db
    .insert(monitorStatusTable)
    .values(
      regions.map((region) => ({
        monitorId,
        region,
        status,
        cronTimestamp: 0,
      })),
    )
    .run();
}

function transitionInput(
  monitorId: number,
  region: string,
  cronTimestamp: number,
) {
  return {
    monitorId,
    region,
    status: "error" as const,
    cronTimestamp,
    deadlineSeconds: DEADLINE_SECONDS,
    rolloutPct: 100,
  };
}

describe("quorum", () => {
  const cases: { regions: number; affected: number }[] = [];
  for (let regions = 1; regions <= 6; regions++) {
    for (let affected = 1; affected <= regions; affected++) {
      cases.push({ regions, affected });
    }
  }

  for (const { regions, affected } of cases) {
    test(`${affected} of ${regions} regions in error`, async () => {
      const { monitorId, regions: list } = await makeMonitor(regions, false);
      await seedRegionStatus(monitorId, list.slice(0, affected - 1), "error");

      const result = await applyStatusTransition(
        transitionInput(monitorId, list[affected - 1], Date.now()),
      );

      // Matches the pre-existing `affected >= regions / 2 || regions === 1`.
      const expected = affected >= regions / 2 || regions === 1;

      expect(result.kind).toBe("evaluated");
      if (result.kind !== "evaluated") return;
      expect(result.quorumCount).toBe(affected);
      expect(result.regionCount).toBe(regions);
      expect(result.transitioned).toBe(expected);
    });
  }
});

describe("duplicated regions", () => {
  test("a region configured twice counts once in the quorum", async () => {
    const row = await createMonitor(workspaceId, {
      regions: "ams,arn,ams,arn,atl,bog",
      active: true,
    });
    await seedRegionStatus(row.id, ["ams"], "error");

    const result = await applyStatusTransition(
      transitionInput(row.id, "arn", Date.now()),
    );

    expect(result.kind).toBe("evaluated");
    if (result.kind !== "evaluated") return;
    expect(result.quorumCount).toBe(2);
    expect(result.regionCount).toBe(4);
    expect(result.transitioned).toBe(true);
  });
});

describe("a result that was queued before the monitor stopped", () => {
  test.each([
    ["paused", { active: false }],
    ["deleted", { deletedAt: new Date() }],
  ])("a %s monitor does not transition", async (_state, change) => {
    const { monitorId, regions } = await makeMonitor(1);
    await db.update(monitor).set(change).where(eq(monitor.id, monitorId)).run();

    const input = transitionInput(monitorId, regions[0], Date.now());

    // the region row is not written, so nothing is left for a resume to trip on
    expect(await applyStatusTransition(input)).toEqual({ kind: "unchanged" });
    const regionRows = await db
      .select()
      .from(monitorStatusTable)
      .where(eq(monitorStatusTable.monitorId, monitorId))
      .all();
    expect(regionRows).toEqual([]);

    // and the transition itself is guarded, for a region row written earlier
    await seedRegionStatus(monitorId, regions, "error");
    const result = await evaluateTransition(input);
    expect(result.kind).toBe("evaluated");
    if (result.kind !== "evaluated") return;
    expect(result.transitioned).toBe(false);
    expect(result.incidentCreatedId).toBeNull();
    expect(result.outboxRows).toEqual([]);
  });
});

describe("regions changed while the monitor is down", () => {
  async function swapRegion(monitorId: number, region: string) {
    await db
      .update(monitor)
      .set({ regions: region })
      .where(eq(monitor.id, monitorId))
      .run();
  }

  async function regionRows(monitorId: number) {
    const rows = await db
      .select({
        region: monitorStatusTable.region,
        status: monitorStatusTable.status,
      })
      .from(monitorStatusTable)
      .where(eq(monitorStatusTable.monitorId, monitorId))
      .all();
    return rows.sort((a, b) => a.region.localeCompare(b.region));
  }

  test("the first success from the new region recovers the monitor", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const down = Date.now();
    await applyStatusTransition(transitionInput(monitorId, regions[0], down));
    await swapRegion(monitorId, "arn");

    const recovery = await applyStatusTransition({
      ...transitionInput(monitorId, "arn", down + 60_000),
      status: "active",
    });

    expect(recovery.kind).toBe("evaluated");
    if (recovery.kind !== "evaluated") return;
    expect(recovery.transitioned).toBe(true);
    expect(recovery.incidentResolvedIds).toHaveLength(1);
    expect(recovery.outboxRows).toHaveLength(1);

    const row = await db
      .select({ status: monitor.status })
      .from(monitor)
      .where(eq(monitor.id, monitorId))
      .get();
    expect(row?.status).toBe("active");
  });

  test("a late result from the dropped region writes nothing", async () => {
    const { monitorId, regions } = await makeMonitor(1, false);
    await swapRegion(monitorId, "arn");

    const late = await applyStatusTransition(
      transitionInput(monitorId, regions[0], Date.now()),
    );

    expect(late.kind).toBe("unchanged");
    expect(await regionRows(monitorId)).toEqual([]);
  });

  test("a region stored with stray whitespace still reports", async () => {
    const row = await createMonitor(workspaceId, {
      regions: "ams, arn",
      active: true,
    });

    const result = await applyStatusTransition(
      transitionInput(row.id, "arn", Date.now()),
    );

    expect(result.kind).toBe("evaluated");
    expect(await regionRows(row.id)).toEqual([
      { region: "arn", status: "error" },
    ]);
  });

  test("a region whose code is only part of a configured one is not configured", async () => {
    const row = await createMonitor(workspaceId, {
      regions: "koyeb_fra",
      active: true,
    });

    const result = await applyStatusTransition(
      transitionInput(row.id, "fra", Date.now()),
    );

    expect(result.kind).toBe("unchanged");
    expect(await regionRows(row.id)).toEqual([]);
  });
});

describe("fast path", () => {
  test("an unchanged region status writes nothing and short-circuits", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const first = await applyStatusTransition(
      transitionInput(monitorId, regions[0], Date.now()),
    );
    expect(first.kind).toBe("evaluated");

    const second = await applyStatusTransition(
      transitionInput(monitorId, regions[0], Date.now() + 1),
    );
    expect(second.kind).toBe("unchanged");
  });

  test("an older cronTimestamp is rejected", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const now = Date.now();
    await applyStatusTransition(transitionInput(monitorId, regions[0], now));

    const stale = await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "active",
      cronTimestamp: now - 60_000,
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 100,
    });

    expect(stale.kind).toBe("unchanged");

    const rows = await db
      .select({ status: monitorStatusTable.status })
      .from(monitorStatusTable)
      .where(
        and(
          eq(monitorStatusTable.monitorId, monitorId),
          eq(monitorStatusTable.region, regions[0]),
        ),
      )
      .all();
    expect(rows[0]?.status).toBe("error");
  });
});

describe("replay", () => {
  test("repeating the same check produces one incident and one outbox row", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const cronTimestamp = Date.now();

    for (let i = 0; i < 5; i++) {
      await applyStatusTransition(
        transitionInput(monitorId, regions[0], cronTimestamp),
      );
    }

    const incidents = await db
      .select({ total: count() })
      .from(monitorIncidentTable)
      .where(
        and(
          eq(monitorIncidentTable.monitorId, monitorId),
          isNull(monitorIncidentTable.resolvedAt),
        ),
      )
      .all();
    expect(incidents[0]?.total).toBe(1);

    const outbox = await db
      .select({ total: count() })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(outbox[0]?.total).toBe(1);
  });

  test("re-evaluating a landed transition writes no second audit row", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const input = transitionInput(monitorId, regions[0], Date.now());

    const opened = await applyStatusTransition(input);
    await evaluateTransition(input);

    if (opened.kind !== "evaluated") throw new Error("expected a transition");
    const audits = await db
      .select({ total: count() })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.workspaceId, workspaceId),
          eq(auditLog.entityType, "monitor_incident"),
          eq(auditLog.entityId, String(opened.incidentCreatedId)),
        ),
      )
      .all();
    expect(audits[0]?.total).toBe(1);
  });
});

describe("decision journal", () => {
  test("records the quorum inputs and the outcome", async () => {
    const { monitorId, regions } = await makeMonitor(3);
    const cronTimestamp = Date.now();

    await applyStatusTransition(
      transitionInput(monitorId, regions[0], cronTimestamp),
    );

    const rows = await db
      .select()
      .from(monitorTransition)
      .where(eq(monitorTransition.monitorId, monitorId))
      .all();

    expect(rows.length).toBe(1);
    expect(rows[0]?.quorumCount).toBe(1);
    expect(rows[0]?.regionCount).toBe(3);
    expect(rows[0]?.transitioned).toBe(false);
    expect(rows[0]?.fromStatus).toBe("active");
    expect(rows[0]?.toStatus).toBe("error");
  });
});

describe("recovery", () => {
  test("resolves the open incident and enqueues a recovery", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const down = Date.now();
    await applyStatusTransition(transitionInput(monitorId, regions[0], down));

    const recovery = await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "active",
      cronTimestamp: down + 60_000,
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 100,
    });

    expect(recovery.kind).toBe("evaluated");
    if (recovery.kind !== "evaluated") return;
    expect(recovery.transitioned).toBe(true);
    expect(recovery.outboxRows.length).toBe(1);

    const open = await db
      .select({ total: count() })
      .from(monitorIncidentTable)
      .where(
        and(
          eq(monitorIncidentTable.monitorId, monitorId),
          isNull(monitorIncidentTable.resolvedAt),
        ),
      )
      .all();
    expect(open[0]?.total).toBe(0);

    const events = await db
      .select({ eventType: notificationOutbox.eventType })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(events.map((row) => row.eventType).sort()).toEqual([
      "alert",
      "recovery",
    ]);
  });

  test("leaves a system audit row for the open and the auto-resolve", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const down = Date.now();
    const opened = await applyStatusTransition(
      transitionInput(monitorId, regions[0], down),
    );
    const recovered = await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "active",
      cronTimestamp: down + 60_000,
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 100,
    });

    if (opened.kind !== "evaluated") throw new Error("expected a transition");
    // pinned so a missing audit row can be told apart from a missing recovery
    expect(opened.incidentCreatedId).not.toBeNull();
    expect(recovered).toMatchObject({
      kind: "evaluated",
      transitioned: true,
      incidentResolvedIds: [opened.incidentCreatedId],
    });
    const rows = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.workspaceId, workspaceId),
          eq(auditLog.entityType, "monitor_incident"),
          eq(auditLog.entityId, String(opened.incidentCreatedId)),
        ),
      )
      .orderBy(auditLog.id)
      .all();

    expect(rows.map((row) => [row.action, row.actorType, row.actorId])).toEqual(
      [
        ["monitor_incident.create", "system", "checker"],
        ["monitor_incident.update", "system", "checker"],
      ],
    );
    expect(rows[1]?.changedFields?.toSorted()).toEqual([
      "autoResolved",
      "resolvedAt",
    ]);

    // Snapshots are the rows the batch wrote, decoded like a drizzle read.
    const stored = await db
      .select()
      .from(monitorIncidentTable)
      .where(eq(monitorIncidentTable.id, opened.incidentCreatedId ?? 0))
      .get();
    expect(rows[0]?.after).toEqual(
      JSON.parse(
        JSON.stringify({ ...stored, resolvedAt: null, autoResolved: false }),
      ),
    );
    expect(rows[1]?.after).toEqual(JSON.parse(JSON.stringify(stored)));
  });
});

describe("concurrency", () => {
  test("parallel region failures produce exactly one incident", async () => {
    const { monitorId, regions } = await makeMonitor(4);
    const cronTimestamp = Date.now();

    await Promise.all(
      regions.map((region) =>
        applyStatusTransition(
          transitionInput(monitorId, region, cronTimestamp),
        ),
      ),
    );

    const incidents = await db
      .select({ total: count() })
      .from(monitorIncidentTable)
      .where(eq(monitorIncidentTable.monitorId, monitorId))
      .all();
    expect(incidents[0]?.total).toBe(1);

    const outbox = await db
      .select({ total: count() })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(outbox[0]?.total).toBe(1);

    const monitorRow = await db
      .select({ status: monitor.status })
      .from(monitor)
      .where(eq(monitor.id, monitorId))
      .all();
    expect(monitorRow[0]?.status).toBe("error");
  });
});

describe("isStaleCheck", () => {
  test("accepts a fresh payload and rejects an old one", () => {
    const now = 1_000_000;
    expect(isStaleCheck(now - 1000, 600_000, now)).toBe(false);
    expect(isStaleCheck(now - 700_000, 600_000, now)).toBe(true);
  });
});

describe("degraded", () => {
  test("enqueues a degraded notification and resolves an open incident", async () => {
    const { monitorId, regions } = await makeMonitor(1);
    const down = Date.now();
    await applyStatusTransition(transitionInput(monitorId, regions[0], down));

    const degraded = await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "degraded",
      cronTimestamp: down + 60_000,
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 100,
    });

    expect(degraded.kind).toBe("evaluated");
    if (degraded.kind !== "evaluated") return;
    expect(degraded.transitioned).toBe(true);
    expect(degraded.outboxRows.length).toBe(1);
    expect(degraded.incidentId).not.toBe(null);

    const events = await db
      .select({
        eventType: notificationOutbox.eventType,
        incidentId: notificationOutbox.incidentId,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(events.map((row) => row.eventType).sort()).toEqual([
      "alert",
      "degraded",
    ]);
    // the degraded row captured the incident before it was resolved
    for (const row of events) expect(row.incidentId).not.toBe(null);

    const open = await db
      .select({ total: count() })
      .from(monitorIncidentTable)
      .where(
        and(
          eq(monitorIncidentTable.monitorId, monitorId),
          isNull(monitorIncidentTable.resolvedAt),
        ),
      )
      .all();
    expect(open[0]?.total).toBe(0);
  });
});

describe("rollout gate", () => {
  test("a row written outside the rollout is not redelivered when the gate opens", async () => {
    const { monitorId, regions } = await makeMonitor(1);

    const result = await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "error",
      cronTimestamp: Date.now(),
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 0,
    });

    expect(result.kind).toBe("evaluated");
    if (result.kind !== "evaluated") return;
    expect(result.transitioned).toBe(true);

    const rows = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(rows.length).toBe(1);
    expect(rows[0]?.deliveryStatus).toBe("settled");
    expect(rows[0]?.outcome).toBe("inline");

    // The inline sender already delivered this one; opening the gate must not
    // make the drainer claim it a second time.
    const summary = await drainOutbox({
      timeoutMs: 100,
      rolloutPct: 100,
      monitorIds: [monitorId],
    });
    expect(summary.claimed).toBe(0);
  });

  test("a row written inside the rollout is claimable", async () => {
    const { monitorId, regions } = await makeMonitor(1);

    await applyStatusTransition({
      monitorId,
      region: regions[0],
      status: "error",
      cronTimestamp: Date.now(),
      deadlineSeconds: DEADLINE_SECONDS,
      rolloutPct: 100,
    });

    const rows = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.monitorId, monitorId))
      .all();
    expect(rows[0]?.deliveryStatus).toBe("pending");
    expect(rows[0]?.outcome).toBe(null);
  });
});
