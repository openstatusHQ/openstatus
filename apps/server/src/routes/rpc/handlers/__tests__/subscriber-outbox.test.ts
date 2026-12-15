import { db, eq, inArray } from "@openstatus/db";
import {
  maintenanceUpdate,
  outbox,
  page,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import {
  type PageUpdateType,
  pageUpdateSubjectKey,
} from "@openstatus/services/page-update/kinds";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  type Mock,
  test,
} from "vitest";

import { app } from "../../../../index";

// With the `subscriber-outbox` flag on, an RPC publish with `notify` writes
// the update's fan-out row once (the mutation's; the handler's notify call is
// a no-op on the same key) and dispatches nothing inline.

const subscriptionSpies = (globalThis as Record<string, unknown>)
  .__subscriptionSpies as {
  dispatchStatusReportUpdate: Mock;
  dispatchMaintenanceUpdate: Mock;
};

// The flag is read from the env at call time; it is on for this whole file.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";

const TEST_PREFIX = "rpc-subscriber-outbox-test";

let authKey: string;
let pageId: number;
const subjects: string[] = [];

function connectRequest(
  service:
    | "status_report.v1.StatusReportService"
    | "maintenance.v1.MaintenanceService",
  method: string,
  body: Record<string, unknown>,
) {
  return app.request(`/rpc/openstatus.${service}/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-openstatus-key": authKey,
    },
    body: JSON.stringify(body),
  });
}

async function expectOneFanout(
  type: PageUpdateType,
  update: { id: number; createdAt: Date | null } | undefined,
) {
  if (!update) throw new Error("update not found");
  const subjectKey = pageUpdateSubjectKey(type, update.id, update.createdAt);
  subjects.push(subjectKey);
  const rows = await db
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, subjectKey))
    .all();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "page_update.fanout",
    dedupKey: subjectKey,
    workspaceId: Number(authKey),
  });
}

beforeAll(async () => {
  const { workspace } = await createTestWorkspace();
  // dev keys resolve to the workspace whose id they are
  authKey = String(workspace.id);
  const row = await db
    .insert(page)
    .values({
      workspaceId: workspace.id,
      title: `${TEST_PREFIX}-page`,
      description: "test page",
      slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
      customDomain: "",
    })
    .returning()
    .get();
  pageId = row.id;
});

afterAll(async () => {
  if (subjects.length > 0) {
    await db.delete(outbox).where(inArray(outbox.subjectKey, subjects));
  }
  // cascades to reports, maintenances and their updates
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

beforeEach(() => {
  subscriptionSpies.dispatchStatusReportUpdate.mockClear();
  subscriptionSpies.dispatchMaintenanceUpdate.mockClear();
});

describe("StatusReportService with the flag on", () => {
  test("create and add-update with notify enqueue one fan-out row each, nothing inline", async () => {
    const created = await connectRequest(
      "status_report.v1.StatusReportService",
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-report`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Looking into it.",
        date: new Date().toISOString(),
        pageId: String(pageId),
        pageComponentIds: [],
        notify: true,
      },
    );
    expect(created.status).toBe(200);
    const { statusReport } = await created.json();
    const [initial] = await db
      .select()
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, Number(statusReport.id)))
      .all();
    await expectOneFanout("status_report_update", initial);

    const added = await connectRequest(
      "status_report.v1.StatusReportService",
      "AddStatusReportUpdate",
      {
        statusReportId: statusReport.id,
        status: "STATUS_REPORT_STATUS_IDENTIFIED",
        message: "Found it.",
        notify: true,
      },
    );
    expect(added.status).toBe(200);
    const updates = await db
      .select()
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, Number(statusReport.id)))
      .all();
    expect(updates).toHaveLength(2);
    await expectOneFanout(
      "status_report_update",
      updates.find((u) => u.id !== initial?.id),
    );

    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();
  });
});

describe("MaintenanceService with the flag on", () => {
  test("create and add-update with notify enqueue one fan-out row each, nothing inline", async () => {
    const from = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const created = await connectRequest(
      "maintenance.v1.MaintenanceService",
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-maintenance`,
        message: "Upgrading.",
        from: from.toISOString(),
        to: new Date(from.getTime() + 60 * 60 * 1000).toISOString(),
        pageId: String(pageId),
        pageComponentIds: [],
        notify: true,
      },
    );
    expect(created.status).toBe(200);
    const { maintenance } = await created.json();
    const [initial] = await db
      .select()
      .from(maintenanceUpdate)
      .where(eq(maintenanceUpdate.maintenanceId, Number(maintenance.id)))
      .all();
    await expectOneFanout("maintenance_update", initial);

    const added = await connectRequest(
      "maintenance.v1.MaintenanceService",
      "AddMaintenanceUpdate",
      { maintenanceId: maintenance.id, message: "Halfway.", notify: true },
    );
    expect(added.status).toBe(200);
    const { maintenanceUpdate: update } = await added.json();
    await expectOneFanout(
      "maintenance_update",
      await db
        .select()
        .from(maintenanceUpdate)
        .where(eq(maintenanceUpdate.id, Number(update.id)))
        .get(),
    );

    expect(subscriptionSpies.dispatchMaintenanceUpdate).not.toHaveBeenCalled();
  });
});
