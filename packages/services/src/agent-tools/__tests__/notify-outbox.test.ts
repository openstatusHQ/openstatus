import { db, eq } from "@openstatus/db";
import {
  maintenanceUpdate,
  outbox,
  page,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import {
  type PageUpdateType,
  pageUpdateSubjectKey,
} from "../../page-update/kinds";
import { agentTools } from "../index";

// With the `subscriber-outbox` flag on, a tool call with `notify` writes the
// update's fan-out row once (the mutation's, then the tool's own notify call
// is a no-op on the same key), sends nothing inline and reports `notified`.

const { dispatchStatusReportUpdate, dispatchMaintenanceUpdate } = vi.hoisted(
  () => ({
    dispatchStatusReportUpdate: vi.fn(async (_id: number) => {}),
    dispatchMaintenanceUpdate: vi.fn(async (_id: number) => {}),
  }),
);
vi.mock("@openstatus/subscriptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/subscriptions")>()),
  dispatchStatusReportUpdate,
  dispatchMaintenanceUpdate,
}));

const TEST_PREFIX = "agent-tools-notify-outbox-test";

// The flag is read from the env at call time; it is on for this whole file.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";

let ctx: ServiceContext;
let pageId: number;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
  const pageRow = await db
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
  pageId = pageRow.id;
});

afterAll(async () => {
  // cascades to reports and maintenances
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

beforeEach(() => {
  dispatchStatusReportUpdate.mockClear();
  dispatchMaintenanceUpdate.mockClear();
});

async function expectOneFanout(
  tx: DB,
  type: PageUpdateType,
  update: { id: number; createdAt: Date | null } | undefined,
) {
  if (!update) throw new Error("update not found");
  const subjectKey = pageUpdateSubjectKey(type, update.id, update.createdAt);
  const rows = await tx
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, subjectKey))
    .all();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "page_update.fanout",
    dedupKey: subjectKey,
    workspaceId: ctx.workspace.id,
  });
}

function reportUpdate(tx: DB, id: number) {
  return tx
    .select()
    .from(statusReportUpdate)
    .where(eq(statusReportUpdate.id, id))
    .get();
}

describe("status report tools with the flag on", () => {
  test("create_status_report and add_status_report_update enqueue once and report notified", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await agentTools.create_status_report.run({
        ctx: c,
        input: agentTools.create_status_report.inputSchema.parse({
          title: `${TEST_PREFIX}-report`,
          status: "investigating",
          message: "looking",
          pageId,
          notify: true,
        }),
      });
      expect(created.notified).toBe(true);
      await expectOneFanout(
        tx,
        "status_report_update",
        await reportUpdate(tx, created.initialUpdateId),
      );

      const added = await agentTools.add_status_report_update.run({
        ctx: c,
        input: agentTools.add_status_report_update.inputSchema.parse({
          statusReportId: created.statusReport.id,
          status: "identified",
          message: "found it",
          notify: true,
        }),
      });
      expect(added.notified).toBe(true);
      await expectOneFanout(
        tx,
        "status_report_update",
        await reportUpdate(tx, added.statusReportUpdateId),
      );

      expect(dispatchStatusReportUpdate).not.toHaveBeenCalled();
    });
  });
});

describe("maintenance tools with the flag on", () => {
  test("create_maintenance and add_maintenance_update enqueue once and report notified", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const from = new Date(Date.now() + 60 * 60 * 1000);
      const created = await agentTools.create_maintenance.run({
        ctx: c,
        input: agentTools.create_maintenance.inputSchema.parse({
          title: `${TEST_PREFIX}-maintenance`,
          message: "upgrading",
          from: from.toISOString(),
          to: new Date(from.getTime() + 60 * 60 * 1000).toISOString(),
          pageId,
          notify: true,
        }),
      });
      expect(created.notified).toBe(true);
      const initial = await tx
        .select()
        .from(maintenanceUpdate)
        .where(eq(maintenanceUpdate.maintenanceId, created.id))
        .get();
      await expectOneFanout(tx, "maintenance_update", initial);

      const added = await agentTools.add_maintenance_update.run({
        ctx: c,
        input: agentTools.add_maintenance_update.inputSchema.parse({
          maintenanceId: created.id,
          message: "halfway",
          notify: true,
        }),
      });
      expect(added.notified).toBe(true);
      await expectOneFanout(
        tx,
        "maintenance_update",
        await tx
          .select()
          .from(maintenanceUpdate)
          .where(eq(maintenanceUpdate.id, added.id))
          .get(),
      );

      expect(dispatchMaintenanceUpdate).not.toHaveBeenCalled();
    });
  });
});
