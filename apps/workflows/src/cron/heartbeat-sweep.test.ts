import { and, db, eq, isNull } from "@openstatus/db";
import { pageMaintenancePauses } from "@openstatus/db/src/maintenance";
import {
  maintenance,
  maintenancesToPageComponents,
  monitor,
  monitorHeartbeatState,
  monitorIncidentTable,
  monitorMaintenanceWindow,
  outbox,
  page,
  pageComponent,
} from "@openstatus/db/src/schema";
import {
  createMaintenanceWindow,
  createMonitor,
  createNotification,
  createPage,
  createPageComponent,
  createTestWorkspace,
  linkNotificationToMonitor,
} from "@openstatus/db/src/test/factories";
import {
  type MonitorNotificationPayload,
  monitorSubjectKey,
} from "@openstatus/services/notification";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";

import { providerToFunction } from "../checker/utils";
import { stubPublishAuditLog } from "../test/stub-audit-log";
import {
  failedPingMessage,
  handleHeartbeatSweepCron,
  missedPingMessage,
} from "./heartbeat-sweep";

const HOUR_MS = 3_600_000;
const GRACE_MS = 300_000;

let stubs: MockInstance[] = [];
let workspaceId: number;

beforeAll(async () => {
  const { workspace } = await createTestWorkspace();
  workspaceId = workspace.id;
});

beforeEach(() => {
  stubs = [
    stubPublishAuditLog(),
    vi
      .spyOn(providerToFunction.email, "sendAlert")
      .mockImplementation(() => Promise.resolve()),
    vi
      .spyOn(providerToFunction.email, "sendRecovery")
      .mockImplementation(() => Promise.resolve()),
  ];
});

afterEach(() => {
  for (const s of stubs) s.mockRestore();
  stubs = [];
});

afterAll(async () => {
  await db.delete(outbox).where(eq(outbox.workspaceId, workspaceId)).run();
  await db
    .delete(monitorMaintenanceWindow)
    .where(eq(monitorMaintenanceWindow.workspaceId, workspaceId))
    .run();
  await db
    .delete(maintenance)
    .where(eq(maintenance.workspaceId, workspaceId))
    .run();
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.workspaceId, workspaceId))
    .run();
  await db.delete(page).where(eq(page.workspaceId, workspaceId)).run();
  await db.delete(monitor).where(eq(monitor.workspaceId, workspaceId)).run();
});

async function createHeartbeat(lastPingAt: number | null) {
  const row = await createMonitor(workspaceId, {
    jobType: "heartbeat",
    url: "",
    regions: "",
    periodicity: "other",
    active: true,
    heartbeatToken: crypto.randomUUID(),
    heartbeatPeriod: HOUR_MS / 1000,
    heartbeatGrace: GRACE_MS / 1000,
  });
  if (lastPingAt !== null) await ping(row.id, lastPingAt);
  const notif = await createNotification(workspaceId);
  await linkNotificationToMonitor(notif.id, row.id);
  return row;
}

async function ping(
  monitorId: number,
  at: number,
  kind: "success" | "fail" = "success",
) {
  const values = {
    lastPingAt: new Date(at),
    lastPingKind: kind,
    nextDueAt: new Date(at + HOUR_MS + GRACE_MS),
  };
  await db
    .insert(monitorHeartbeatState)
    .values({ monitorId, ...values })
    .onConflictDoUpdate({
      target: monitorHeartbeatState.monitorId,
      set: values,
    })
    .run();
}

async function statusOf(monitorId: number) {
  const row = await db
    .select({ status: monitor.status })
    .from(monitor)
    .where(eq(monitor.id, monitorId))
    .get();
  return row?.status;
}

async function openIncidents(monitorId: number) {
  return db
    .select()
    .from(monitorIncidentTable)
    .where(
      and(
        eq(monitorIncidentTable.monitorId, monitorId),
        isNull(monitorIncidentTable.resolvedAt),
      ),
    )
    .all();
}

async function alertsOf(monitorId: number) {
  const rows = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(eq(outbox.subjectKey, monitorSubjectKey(monitorId)))
    .orderBy(outbox.id)
    .all();
  return rows.map((row) => row.payload as MonitorNotificationPayload);
}

describe("handleHeartbeatSweepCron", () => {
  test("an overdue heartbeat goes down with an incident and an alert", async () => {
    const lastPing = Date.now() - 2 * HOUR_MS;
    const row = await createHeartbeat(lastPing);

    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("error");
    const incidents = await openIncidents(row.id);
    expect(incidents).toHaveLength(1);
    expect(incidents[0]?.startedAt?.getTime()).toBe(
      Math.floor((lastPing + HOUR_MS + GRACE_MS) / 1000) * 1000,
    );
    const alerts = await alertsOf(row.id);
    expect(alerts.map((r) => r.eventType)).toEqual(["alert"]);
  });

  test("a second sweep does not alert again", async () => {
    const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);

    await handleHeartbeatSweepCron();
    await handleHeartbeatSweepCron();

    expect(await alertsOf(row.id)).toHaveLength(1);
    expect(await openIncidents(row.id)).toHaveLength(1);
  });

  test("a ping after the miss recovers it and resolves the incident", async () => {
    const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);
    await handleHeartbeatSweepCron();
    expect(await statusOf(row.id)).toBe("error");

    await ping(row.id, Date.now());
    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
    expect(await openIncidents(row.id)).toHaveLength(0);
    const events = (await alertsOf(row.id)).map((r) => r.eventType);
    expect(events).toEqual(["alert", "recovery"]);
  });

  test("a /fail takes it down at the failure, and a ping recovers it", async () => {
    const failedAt = Date.now() - 60_000;
    const row = await createHeartbeat(failedAt - HOUR_MS);
    await ping(row.id, failedAt, "fail");

    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("error");
    const incidents = await openIncidents(row.id);
    expect(incidents).toHaveLength(1);
    expect(incidents[0]?.startedAt?.getTime()).toBe(
      Math.floor(failedAt / 1000) * 1000,
    );
    expect((await alertsOf(row.id)).map((r) => r.eventType)).toEqual(["alert"]);

    await ping(row.id, Date.now());
    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
    expect(await openIncidents(row.id)).toHaveLength(0);
  });

  test("a failed heartbeat whose deadline then lapses does not alert again", async () => {
    const row = await createHeartbeat(null);
    await ping(row.id, Date.now() - 2 * HOUR_MS, "fail");

    await handleHeartbeatSweepCron();
    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("error");
    expect(await alertsOf(row.id)).toHaveLength(1);
  });

  test("a heartbeat on time is left alone", async () => {
    const row = await createHeartbeat(Date.now());
    await handleHeartbeatSweepCron();
    expect(await statusOf(row.id)).toBe("active");
    expect(await alertsOf(row.id)).toHaveLength(0);
  });

  test("a heartbeat waiting for its first ping never alerts", async () => {
    const row = await createHeartbeat(null);
    await db
      .insert(monitorHeartbeatState)
      .values({ monitorId: row.id, lastPingAt: null, nextDueAt: null })
      .run();

    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
    expect(await alertsOf(row.id)).toHaveLength(0);
  });

  test("a paused heartbeat is skipped", async () => {
    const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);
    await db
      .update(monitor)
      .set({ active: false })
      .where(eq(monitor.id, row.id))
      .run();

    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
  });

  // runs on the wall clock: delete with the status-page branch after the migration
  test.skipIf(!pageMaintenancePauses(new Date()))(
    "a heartbeat in a status-page maintenance is skipped",
    async () => {
      const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);
      const statusPage = await createPage(workspaceId);
      const component = await createPageComponent(workspaceId, statusPage.id, {
        type: "monitor",
        monitorId: row.id,
      });
      const [window] = await db
        .insert(maintenance)
        .values({
          title: "db upgrade",
          message: "",
          from: new Date(Date.now() - HOUR_MS),
          to: new Date(Date.now() + HOUR_MS),
          workspaceId,
          pageId: statusPage.id,
        })
        .returning();
      if (!window) throw new Error("maintenance insert returned no row");
      await db
        .insert(maintenancesToPageComponents)
        .values({ maintenanceId: window.id, pageComponentId: component.id })
        .run();

      await handleHeartbeatSweepCron();

      expect(await statusOf(row.id)).toBe("active");
    },
  );

  test("a heartbeat under a pause window is skipped", async () => {
    const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);
    await createMaintenanceWindow(workspaceId, {
      monitorIds: [row.id],
      mode: "pause",
      from: new Date(Date.now() - HOUR_MS),
      to: new Date(Date.now() + HOUR_MS),
    });

    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
  });

  test("a ping inside a pause window closes the outage that was open before it", async () => {
    const row = await createHeartbeat(Date.now() - 2 * HOUR_MS);
    await handleHeartbeatSweepCron();
    expect(await statusOf(row.id)).toBe("error");

    await createMaintenanceWindow(workspaceId, {
      monitorIds: [row.id],
      mode: "pause",
      from: new Date(Date.now() - HOUR_MS),
      to: new Date(Date.now() + HOUR_MS),
    });
    await ping(row.id, Date.now());
    await handleHeartbeatSweepCron();

    expect(await statusOf(row.id)).toBe("active");
    expect(await openIncidents(row.id)).toHaveLength(0);
  });

  test("a deadline missed inside a continue window goes down once the window ends", async () => {
    const now = Date.now();
    const row = await createHeartbeat(now - 2 * HOUR_MS);
    const to = now + HOUR_MS;
    await createMaintenanceWindow(workspaceId, {
      monitorIds: [row.id],
      mode: "continue",
      from: new Date(now - 2 * HOUR_MS),
      to: new Date(to),
    });

    await handleHeartbeatSweepCron(now);
    expect(await statusOf(row.id)).toBe("active");
    expect(await alertsOf(row.id)).toHaveLength(0);

    await handleHeartbeatSweepCron(to + 1000);
    expect(await statusOf(row.id)).toBe("error");
    expect(await openIncidents(row.id)).toHaveLength(1);
  });
});

test("failedPingMessage", () => {
  expect(failedPingMessage({ last_ping_at: Date.UTC(2026, 0, 1) })).toBe(
    "Job reported a failure at 2026-01-01T00:00:00.000Z",
  );
});

test("missedPingMessage", () => {
  expect(
    missedPingMessage({
      last_ping_at: Date.UTC(2026, 0, 1),
      heartbeat_period: 86_400,
      heartbeat_grace: 1_800,
    }),
  ).toBe(
    "No ping since 2026-01-01T00:00:00.000Z, expected every 1d (+30m grace)",
  );
});
