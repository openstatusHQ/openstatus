import { and, asc, db, eq } from "@openstatus/db";
import {
  event,
  incident as incidentTable,
  incidentEvent,
  outbox,
} from "@openstatus/db/src/schema";
import { createPage } from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import { type DB, type ServiceContext, withTransaction } from "../../context";
import {
  declareIncident,
  deleteIncident,
  linkIncidentStatusReport,
  setIncidentStatus,
  unlinkIncidentStatusReport,
} from "../../incident";
import {
  addMaintenanceUpdate,
  createMaintenance,
  deleteMaintenance,
  deleteMaintenanceUpdate,
  updateMaintenance,
  updateMaintenanceUpdate,
} from "../../maintenance";
import { deletePage } from "../../page";
import {
  addStatusReportUpdate,
  createStatusReport,
  deleteStatusReport,
  deleteStatusReportUpdate,
  updateStatusReport,
  updateStatusReportUpdate,
} from "../../status-report";
import { emitEvent, emitEvents } from "../emit";
import { eventSubjectKey, webhookFanout } from "../kinds";

// A mutation records a thin event and enqueues its fan-out in its own
// transaction, and only for workspaces with the `webhook-events` flag.

const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;

function setFlag(on: boolean) {
  if (on) processEnv.OPENSTATUS_FEATURES = "webhook-events";
  else delete processEnv.OPENSTATUS_FEATURES;
}

let ctx: ServiceContext;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
});

afterAll(() => {
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

async function readEvents(tx: DB, workspaceId = ctx.workspace.id) {
  return tx
    .select()
    .from(event)
    .where(eq(event.workspaceId, workspaceId))
    .orderBy(asc(event.id))
    .all();
}

const types = async (tx: DB) => (await readEvents(tx)).map((e) => e.type);

function withDb(tx: DB): ServiceContext {
  return { ...ctx, db: tx };
}

async function createReport(tx: DB, pageId: number) {
  return createStatusReport({
    ctx: withDb(tx),
    input: {
      title: "API degraded",
      status: "investigating",
      message: "Looking into it",
      date: new Date(),
      pageId,
    },
  });
}

// A savepoint is a new handle, so each step records its events as a mutation
// in a transaction of its own would.
function inOwnTx<T>(
  tx: DB,
  fn: (ctx: ServiceContext) => Promise<T>,
): Promise<T> {
  return tx.transaction((step) => fn(withDb(step)));
}

async function declareLinked(tx: DB, statusReportId: number) {
  const declared = await inOwnTx(tx, (ctx) =>
    declareIncident({ ctx, input: { title: "API down", severity: "major" } }),
  );
  await inOwnTx(tx, (ctx) =>
    linkIncidentStatusReport({
      ctx,
      input: { id: declared.id, statusReportId },
    }),
  );
  return declared;
}

/** What an unlink leaves behind, without the ids that differ per incident. */
async function unlinkTrail(tx: DB, incidentId: number) {
  const row = await tx
    .select({ statusReportId: incidentTable.statusReportId })
    .from(incidentTable)
    .where(eq(incidentTable.id, incidentId))
    .get();
  const [audit] = await readAuditLog({
    workspaceId: ctx.workspace.id,
    entityType: "incident",
    entityId: incidentId,
    db: tx,
  });
  const timeline = await tx
    .select({ type: incidentEvent.type })
    .from(incidentEvent)
    .where(eq(incidentEvent.incidentId, incidentId))
    .orderBy(asc(incidentEvent.id))
    .all();
  const events = (await readEvents(tx)).filter(
    (e) =>
      e.type.startsWith("incident.") &&
      (e.data as Record<string, string>).incident === String(incidentId),
  );
  return {
    statusReportId: row?.statusReportId,
    lastAudit: {
      action: audit?.action,
      after: { statusReportId: audit?.after?.statusReportId },
    },
    timeline: timeline.map((e) => e.type),
    events: events.map((e) => e.type),
  };
}

describe("emitEvent", () => {
  test("is a no-op while the flag is off", async () => {
    setFlag(false);
    await withTestTransaction(async (tx) => {
      const id = await emitEvent(tx, withDb(tx), {
        type: "status_report.created",
        data: { status_report: "1" },
      });
      expect(id).toBeNull();
      expect(await readEvents(tx)).toEqual([]);
    });
  });

  test("records the event and enqueues its fan-out with the flag on", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const id = await emitEvent(tx, withDb(tx), {
        type: "status_report.created",
        data: { status_report: "45" },
      });
      expect(id).not.toBeNull();

      const [row] = await readEvents(tx);
      expect(row).toMatchObject({
        id,
        type: "status_report.created",
        data: { status_report: "45" },
      });

      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.subjectKey, eventSubjectKey(id ?? 0)))
        .all();
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({
        kind: webhookFanout.kind,
        dedupKey: eventSubjectKey(id ?? 0),
        orderingKey: null,
        workspaceId: ctx.workspace.id,
        payload: { eventId: id },
      });
    });
  });

  test("rolls back with the mutation's transaction", async () => {
    setFlag(true);
    await expect(
      withTransaction(ctx, async (tx) => {
        await emitEvent(tx, ctx, {
          type: "maintenance.created",
          data: { maintenance: "7" },
        });
        throw new Error("mutation failed");
      }),
    ).rejects.toThrow("mutation failed");
    expect(await readEvents(db)).toEqual([]);
    const queued = await db
      .select()
      .from(outbox)
      .where(
        and(
          eq(outbox.workspaceId, ctx.workspace.id),
          eq(outbox.kind, webhookFanout.kind),
        ),
      )
      .all();
    expect(queued).toEqual([]);
  });

  test("records the same type and data once per transaction", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const event = {
        type: "incident.updated",
        data: { incident: "3" },
      } as const;
      const first = await emitEvent(tx, withDb(tx), event);
      const second = await emitEvent(tx, withDb(tx), event);
      expect(first).not.toBeNull();
      expect(second).toBeNull();
      expect(await readEvents(tx)).toHaveLength(1);
    });
  });

  test("fails closed on data the catalog rejects", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      await expect(
        emitEvent(tx, withDb(tx), {
          type: "status_report.created",
          // @ts-expect-error -- the wrong resource for the type
          data: { maintenance: "1" },
        }),
      ).rejects.toThrow();
      await expect(
        emitEvents(tx, withDb(tx), [
          // @ts-expect-error -- sent by sendWebhookTestEvent only
          { type: "webhook.test", data: {} },
        ]),
      ).rejects.toThrow();
    });
  });
});

describe("mutations emit events", () => {
  test("status reports: created, updated (resolving too), deleted, each with its updates", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      const created = await createReport(tx, page.id);
      const { statusReport } = created;
      const data = { status_report: String(statusReport.id) };
      const update = (id: number) => ({
        status_report_update: String(id),
        ...data,
      });
      expect(await readEvents(tx)).toMatchObject([
        { type: "status_report.created", data },
        {
          type: "status_report_update.created",
          data: update(created.initialUpdate.id),
        },
      ]);

      const identified = await inOwnTx(tx, (ctx) =>
        addStatusReportUpdate({
          ctx,
          input: {
            statusReportId: statusReport.id,
            status: "identified",
            message: "Found it",
          },
        }),
      );
      // the update's own event, then the report that holds it
      expect((await readEvents(tx)).slice(2)).toMatchObject([
        {
          type: "status_report_update.created",
          data: update(identified.statusReportUpdate.id),
        },
        { type: "status_report.updated", data },
      ]);

      const edited = await inOwnTx(tx, (ctx) =>
        updateStatusReportUpdate({
          ctx,
          input: { id: identified.statusReportUpdate.id, message: "Found" },
        }),
      );
      const resolved = await inOwnTx(tx, (ctx) =>
        addStatusReportUpdate({
          ctx,
          input: {
            statusReportId: statusReport.id,
            status: "resolved",
            message: "Fixed",
          },
        }),
      );
      await inOwnTx(tx, (ctx) =>
        deleteStatusReportUpdate({ ctx, input: { id: edited.id } }),
      );
      // resolving is an update like any other: no `resolved` verb
      expect((await readEvents(tx)).slice(4)).toMatchObject([
        { type: "status_report_update.updated", data: update(edited.id) },
        { type: "status_report.updated", data },
        {
          type: "status_report_update.created",
          data: update(resolved.statusReportUpdate.id),
        },
        { type: "status_report.updated", data },
        { type: "status_report_update.deleted", data: update(edited.id) },
        { type: "status_report.updated", data },
      ]);

      await inOwnTx(tx, (ctx) =>
        deleteStatusReport({ ctx, input: { id: statusReport.id } }),
      );
      // the report's `deleted`, then one per update that went with it
      expect((await readEvents(tx)).slice(10)).toMatchObject([
        { type: "status_report.deleted", data },
        {
          type: "status_report_update.deleted",
          data: update(created.initialUpdate.id),
        },
        {
          type: "status_report_update.deleted",
          data: update(resolved.statusReportUpdate.id),
        },
      ]);
    });
  });

  test("a report edit that edits its latest update records one updated for each", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      const { statusReport } = await createReport(tx, page.id);
      await inOwnTx(tx, (ctx) =>
        updateStatusReport({
          ctx,
          input: { id: statusReport.id, status: "resolved" },
        }),
      );
      expect(await types(tx)).toEqual([
        "status_report.created",
        "status_report_update.created",
        "status_report_update.updated",
        "status_report.updated",
      ]);
    });
  });

  test("maintenances: created, updated, deleted, each with its updates", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      const created = await createMaintenance({
        ctx: withDb(tx),
        input: {
          title: "DB upgrade",
          message: "Upgrading",
          from: new Date(Date.now() + 60 * 60 * 1000),
          to: new Date(Date.now() + 2 * 60 * 60 * 1000),
          pageId: page.id,
        },
      });
      const data = { maintenance: String(created.maintenance.id) };
      const update = (id: number) => ({
        maintenance_update: String(id),
        ...data,
      });
      const added = await inOwnTx(tx, (ctx) =>
        addMaintenanceUpdate({
          ctx,
          input: { maintenanceId: created.maintenance.id, message: "Halfway" },
        }),
      );
      await inOwnTx(tx, (ctx) =>
        updateMaintenanceUpdate({
          ctx,
          input: { id: added.id, message: "Almost done" },
        }),
      );
      // the maintenance's message is its newest update's text
      await inOwnTx(tx, (ctx) =>
        updateMaintenance({
          ctx,
          input: { id: created.maintenance.id, message: "Done soon" },
        }),
      );
      await inOwnTx(tx, (ctx) =>
        deleteMaintenanceUpdate({ ctx, input: { id: added.id } }),
      );
      await inOwnTx(tx, (ctx) =>
        deleteMaintenance({ ctx, input: { id: created.maintenance.id } }),
      );
      expect(await readEvents(tx)).toMatchObject([
        { type: "maintenance.created", data },
        {
          type: "maintenance_update.created",
          data: update(created.initialUpdate.id),
        },
        { type: "maintenance_update.created", data: update(added.id) },
        { type: "maintenance.updated", data },
        { type: "maintenance_update.updated", data: update(added.id) },
        { type: "maintenance.updated", data },
        { type: "maintenance_update.updated", data: update(added.id) },
        { type: "maintenance.updated", data },
        { type: "maintenance_update.deleted", data: update(added.id) },
        { type: "maintenance.updated", data },
        { type: "maintenance.deleted", data },
        {
          type: "maintenance_update.deleted",
          data: update(created.initialUpdate.id),
        },
      ]);
    });
  });

  test("incidents: created, then only updated on resolve", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const incident = await declareIncident({
        ctx: withDb(tx),
        input: { title: "API down", severity: "major" },
      });
      await setIncidentStatus({
        ctx: withDb(tx),
        input: { id: incident.id, status: "resolved" },
      });
      const data = { incident: String(incident.id) };
      expect(await readEvents(tx)).toMatchObject([
        { type: "incident.created", data },
        { type: "incident.updated", data },
      ]);
    });
  });

  test("incidents: deleted", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const declared = await declareIncident({
        ctx: withDb(tx),
        input: { title: "API down", severity: "major" },
      });
      await deleteIncident({ ctx: withDb(tx), input: { id: declared.id } });
      const data = { incident: String(declared.id) };
      expect(await readEvents(tx)).toMatchObject([
        { type: "incident.created", data },
        { type: "incident.deleted", data },
      ]);
    });
  });

  test("linking, unlinking and deleting the linked report each record incident.updated", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      const { statusReport } = await createReport(tx, page.id);
      const declared = await declareLinked(tx, statusReport.id);
      await inOwnTx(tx, (ctx) =>
        unlinkIncidentStatusReport({ ctx, input: { id: declared.id } }),
      );
      await inOwnTx(tx, (ctx) =>
        linkIncidentStatusReport({
          ctx,
          input: { id: declared.id, statusReportId: statusReport.id },
        }),
      );
      await inOwnTx(tx, (ctx) =>
        deleteStatusReport({ ctx, input: { id: statusReport.id } }),
      );
      const data = { incident: String(declared.id) };
      // link, unlink, link again, then the report delete's unlink
      expect(
        (await readEvents(tx)).filter((e) => e.type.startsWith("incident.")),
      ).toMatchObject([
        { type: "incident.created", data },
        { type: "incident.updated", data },
        { type: "incident.updated", data },
        { type: "incident.updated", data },
        { type: "incident.updated", data },
      ]);
    });
  });

  test.each([
    ["on", true],
    ["off", false],
  ])(
    "deleting a page unlinks its reports' incidents as a report delete does (flag %s)",
    async (_, flag) => {
      setFlag(flag);
      await withTestTransaction(async (tx) => {
        const viaReport = await createPage(ctx.workspace.id, {}, tx);
        const viaPage = await createPage(ctx.workspace.id, {}, tx);
        const directReport = await createReport(tx, viaReport.id);
        const cascadedReport = await createReport(tx, viaPage.id);
        const direct = await declareLinked(tx, directReport.statusReport.id);
        const cascaded = await declareLinked(
          tx,
          cascadedReport.statusReport.id,
        );

        await inOwnTx(tx, (ctx) =>
          deleteStatusReport({
            ctx,
            input: { id: directReport.statusReport.id },
          }),
        );
        await inOwnTx(tx, (ctx) =>
          deletePage({ ctx, input: { id: viaPage.id } }),
        );

        const expected = {
          statusReportId: null,
          lastAudit: {
            action: "incident.update",
            after: { statusReportId: null },
          },
          timeline: [
            "declared",
            "status_report_linked",
            "status_report_unlinked",
          ],
          events: flag
            ? ["incident.created", "incident.updated", "incident.updated"]
            : [],
        };
        expect(await unlinkTrail(tx, direct.id)).toEqual(expected);
        expect(await unlinkTrail(tx, cascaded.id)).toEqual(expected);
      });
    },
  );

  test("deleting a page records its deleted and one per cascaded report, maintenance and update", async () => {
    setFlag(true);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      const report = await createReport(tx, page.id);
      const { statusReport } = report;
      const scheduled = await createMaintenance({
        ctx: withDb(tx),
        input: {
          title: "DB upgrade",
          message: "Upgrading",
          from: new Date(Date.now() + 60 * 60 * 1000),
          to: new Date(Date.now() + 2 * 60 * 60 * 1000),
          pageId: page.id,
        },
      });
      const { maintenance } = scheduled;
      await deletePage({ ctx: withDb(tx), input: { id: page.id } });
      const events = await readEvents(tx);
      expect(events.slice(4)).toMatchObject([
        { type: "status_page.deleted", data: { status_page: String(page.id) } },
        {
          type: "status_report.deleted",
          data: { status_report: String(statusReport.id) },
        },
        {
          type: "maintenance.deleted",
          data: { maintenance: String(maintenance.id) },
        },
        {
          type: "status_report_update.deleted",
          data: {
            status_report_update: String(report.initialUpdate.id),
            status_report: String(statusReport.id),
          },
        },
        {
          type: "maintenance_update.deleted",
          data: {
            maintenance_update: String(scheduled.initialUpdate.id),
            maintenance: String(maintenance.id),
          },
        },
      ]);
    });
  });

  test("no events while the flag is off", async () => {
    setFlag(false);
    await withTestTransaction(async (tx) => {
      const page = await createPage(ctx.workspace.id, {}, tx);
      await createReport(tx, page.id);
      await declareIncident({
        ctx: withDb(tx),
        input: { title: "API down", severity: "minor" },
      });
      expect(await readEvents(tx)).toEqual([]);
    });
  });
});
