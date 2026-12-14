import { db, eq, inArray } from "@openstatus/db";
import {
  maintenance,
  outbox,
  outboxDeadLetter,
  outboxSummary,
  page,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { enqueue } from "@openstatus/outbox";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import { type DB, type ServiceContext, withTransaction } from "../../context";
import { addMaintenanceUpdate } from "../../maintenance/add-update";
import { createMaintenance } from "../../maintenance/create";
import { deleteMaintenance } from "../../maintenance/delete";
import { deleteMaintenanceUpdate } from "../../maintenance/delete-update";
import { deletePage } from "../../page/delete";
import { addStatusReportUpdate } from "../../status-report/add-update";
import { createStatusReport } from "../../status-report/create";
import {
  deleteStatusReport,
  deleteStatusReportUpdate,
} from "../../status-report/delete";
import { getPageUpdateDelivery } from "../delivery-status";
import { forgetCascadedPageUpdates } from "../enqueue";
import {
  type PageUpdateType,
  pageUpdateEmail,
  pageUpdateSubjectKey,
  pageUpdateWebhook,
  subscriberDedupKey,
  subscriberOrderingKey,
} from "../kinds";

// Deleting an update, or the report, maintenance or page that holds it,
// forgets everything the outbox holds for it, in the delete's own
// transaction: its ids are reused, so nothing of the old update may remain.

const TEST_PREFIX = "svc-page-update-cancel-test";

let ctx: ServiceContext;
let pageId: number;

const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;

beforeAll(async () => {
  processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";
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

type Update = { id: number; createdAt: Date | null };

const keyOf = (type: PageUpdateType, update: Update) =>
  pageUpdateSubjectKey(type, update.id, update.createdAt);

/**
 * The fan-out row is written by `notify`; beside it go two delivery rows, a
 * dead letter and a retention summary.
 */
async function enqueueDeliveries(tx: DB, type: PageUpdateType, update: Update) {
  const updateId = update.id;
  const subjectKey = keyOf(type, update);
  for (const [definition, subscriberId] of [
    [pageUpdateEmail, 1_000_001],
    [pageUpdateWebhook, 1_000_002],
  ] as const) {
    await enqueue(tx, definition, {
      dedupKey: subscriberDedupKey(subjectKey, subscriberId),
      subjectKey,
      orderingKey: subscriberOrderingKey(subscriberId),
      workspaceId: ctx.workspace.id,
      payload: { type, updateId, subscriberId },
    });
  }
  const now = Math.floor(Date.now() / 1000);
  await tx.insert(outboxDeadLetter).values({
    // the two update tables share an id space, the dead letters do not
    outboxId:
      (type === "status_report_update" ? 2_000_000_000 : 2_100_000_000) -
      updateId,
    kind: pageUpdateEmail.kind,
    dedupKey: subscriberDedupKey(subjectKey, 1_000_003),
    subjectKey,
    workspaceId: ctx.workspace.id,
    payload: { type, updateId, subscriberId: 1_000_003 },
    attempts: 3,
    finalError: "bounced",
    diedAt: now,
  });
  await tx.insert(outboxSummary).values({
    subjectKey,
    kind: pageUpdateEmail.kind,
    workspaceId: ctx.workspace.id,
    delivered: 3,
    updatedAt: now,
  });
}

function rowsFor(tx: DB, type: PageUpdateType, update: Update) {
  return tx
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, keyOf(type, update)))
    .all();
}

function summaryFor(tx: DB, type: PageUpdateType, update: Update) {
  return tx
    .select()
    .from(outboxSummary)
    .where(eq(outboxSummary.subjectKey, keyOf(type, update)))
    .all();
}

function deadFor(tx: DB, type: PageUpdateType, update: Update) {
  return tx
    .select()
    .from(outboxDeadLetter)
    .where(eq(outboxDeadLetter.subjectKey, keyOf(type, update)))
    .all();
}

async function expectForgotten(tx: DB, type: PageUpdateType, update: Update) {
  expect(await rowsFor(tx, type, update)).toHaveLength(0);
  expect(await deadFor(tx, type, update)).toHaveLength(0);
  expect(await summaryFor(tx, type, update)).toHaveLength(0);
}

async function reportWithTwoUpdates(c: ServiceContext) {
  const { statusReport: report, initialUpdate } = await createStatusReport({
    ctx: c,
    input: {
      title: `${TEST_PREFIX}-report`,
      status: "investigating",
      message: "m",
      date: new Date(),
      pageId,
      pageComponentIds: [],
      notify: true,
    },
  });
  const { statusReportUpdate: added } = await addStatusReportUpdate({
    ctx: c,
    input: {
      statusReportId: report.id,
      status: "identified",
      message: "m",
      notify: true,
    },
  });
  return { report, initialUpdate, added };
}

async function maintenanceWithTwoUpdates(c: ServiceContext) {
  const from = new Date(Date.now() + 60 * 60 * 1000);
  const { maintenance: row, initialUpdate } = await createMaintenance({
    ctx: c,
    input: {
      title: `${TEST_PREFIX}-maintenance`,
      message: "m",
      from,
      to: new Date(from.getTime() + 60 * 60 * 1000),
      pageId,
      pageComponentIds: [],
      notify: true,
    },
  });
  const added = await addMaintenanceUpdate({
    ctx: c,
    input: { maintenanceId: row.id, message: "m", notify: true },
  });
  return { maintenance: row, initialUpdate, added };
}

describe("status reports", () => {
  test("deleting an update forgets its rows, dead letters and summary, and only its", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate, added } = await reportWithTwoUpdates(c);
      await enqueueDeliveries(tx, "status_report_update", added);

      await deleteStatusReportUpdate({ ctx: c, input: { id: added.id } });

      await expectForgotten(tx, "status_report_update", added);
      const [kept] = await rowsFor(tx, "status_report_update", initialUpdate);
      expect(kept?.deliveryStatus).toBe("pending");
    });
  });

  test("deleting the report forgets every update", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { report, initialUpdate, added } = await reportWithTwoUpdates(c);
      await enqueueDeliveries(tx, "status_report_update", initialUpdate);
      await enqueueDeliveries(tx, "status_report_update", added);

      await deleteStatusReport({ ctx: c, input: { id: report.id } });

      await expectForgotten(tx, "status_report_update", initialUpdate);
      await expectForgotten(tx, "status_report_update", added);
    });
  });
});

describe("maintenances", () => {
  test("deleting an update forgets its rows, dead letters and summary", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate, added } = await maintenanceWithTwoUpdates(c);
      await enqueueDeliveries(tx, "maintenance_update", added);

      await deleteMaintenanceUpdate({ ctx: c, input: { id: added.id } });

      await expectForgotten(tx, "maintenance_update", added);
      const [kept] = await rowsFor(tx, "maintenance_update", initialUpdate);
      expect(kept?.deliveryStatus).toBe("pending");
    });
  });

  test("deleting the maintenance forgets every update", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const {
        maintenance: row,
        initialUpdate,
        added,
      } = await maintenanceWithTwoUpdates(c);
      await enqueueDeliveries(tx, "maintenance_update", initialUpdate);
      await enqueueDeliveries(tx, "maintenance_update", added);

      await deleteMaintenance({ ctx: c, input: { id: row.id } });

      await expectForgotten(tx, "maintenance_update", initialUpdate);
      await expectForgotten(tx, "maintenance_update", added);
    });
  });
});

describe("pages", () => {
  test("deleting the page forgets every update of its reports and maintenances", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const pageRow = await tx
        .insert(page)
        .values({
          workspaceId: ctx.workspace.id,
          title: `${TEST_PREFIX}-doomed`,
          description: "test page",
          slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
          customDomain: "",
        })
        .returning()
        .get();
      const { statusReport: report, initialUpdate: reportUpdate } =
        await createStatusReport({
          ctx: c,
          input: {
            title: `${TEST_PREFIX}-report`,
            status: "investigating",
            message: "m",
            date: new Date(),
            pageId: pageRow.id,
            pageComponentIds: [],
            notify: true,
          },
        });
      const from = new Date(Date.now() + 60 * 60 * 1000);
      const { initialUpdate: windowUpdate } = await createMaintenance({
        ctx: c,
        input: {
          title: `${TEST_PREFIX}-maintenance`,
          message: "m",
          from,
          to: new Date(from.getTime() + 60 * 60 * 1000),
          pageId: pageRow.id,
          pageComponentIds: [],
          notify: true,
        },
      });
      await enqueueDeliveries(tx, "status_report_update", reportUpdate);
      await enqueueDeliveries(tx, "maintenance_update", windowUpdate);
      // an update on the page this suite keeps stays untouched
      const { initialUpdate: kept } = await reportWithTwoUpdates(c);

      await deletePage({ ctx: c, input: { id: pageRow.id } });

      await expectForgotten(tx, "status_report_update", reportUpdate);
      await expectForgotten(tx, "maintenance_update", windowUpdate);
      expect(await rowsFor(tx, "status_report_update", kept)).toHaveLength(1);
      expect(
        await tx
          .select()
          .from(statusReport)
          .where(eq(statusReport.id, report.id))
          .all(),
      ).toHaveLength(0);
      expect(
        await tx
          .select()
          .from(maintenance)
          .where(eq(maintenance.pageId, pageRow.id))
          .all(),
      ).toHaveLength(0);
    });
  });
});

describe("a report with many updates", () => {
  test("is forgotten in a bounded number of statements", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { statusReport: report } = await createStatusReport({
        ctx: c,
        input: {
          title: `${TEST_PREFIX}-long`,
          status: "investigating",
          message: "m",
          date: new Date(),
          pageId,
          pageComponentIds: [],
          notify: false,
        },
      });
      const date = new Date();
      const more = await tx
        .insert(statusReportUpdate)
        .values(
          Array.from({ length: 1199 }, () => ({
            statusReportId: report.id,
            status: "monitoring" as const,
            date,
            message: "m",
          })),
        )
        .returning({
          id: statusReportUpdate.id,
          createdAt: statusReportUpdate.createdAt,
        });
      const last = more.at(-1);
      if (!last) throw new Error("no updates inserted");
      await enqueueDeliveries(tx, "status_report_update", last);

      // 1,200 updates: three chunks of at most 500 keys, three deletes each
      let deletes = 0;
      const counted = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop === "delete") {
            return (...args: Parameters<DB["delete"]>) => {
              deletes += 1;
              return target.delete(...args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      await forgetCascadedPageUpdates({
        tx: counted,
        scope: { statusReportId: report.id },
      });

      expect(deletes).toBe(9);
      await expectForgotten(tx, "status_report_update", last);
    });
  });
});

describe("a reused update id", () => {
  test("the next update with the id is sent and reported on its own", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { report, added } = await reportWithTwoUpdates(c);
      // move the update a minute back, so the next one with its id is
      // created in another second; its fan-out row moves with it
      const old = {
        id: added.id,
        createdAt: new Date(Math.floor(Date.now() / 1000 - 60) * 1000),
      };
      await tx
        .update(statusReportUpdate)
        .set({ createdAt: old.createdAt })
        .where(eq(statusReportUpdate.id, added.id));
      await tx
        .update(outbox)
        .set({
          subjectKey: keyOf("status_report_update", old),
          dedupKey: keyOf("status_report_update", old),
        })
        .where(eq(outbox.subjectKey, keyOf("status_report_update", added)));
      await enqueueDeliveries(tx, "status_report_update", old);

      await deleteStatusReportUpdate({ ctx: c, input: { id: added.id } });
      await expectForgotten(tx, "status_report_update", old);
      // a leftover no delete reached: the guard is the key, not the delete
      const stale = keyOf("status_report_update", old);
      await tx.insert(outboxDeadLetter).values({
        outboxId: 1_999_999_999,
        kind: pageUpdateEmail.kind,
        dedupKey: subscriberDedupKey(stale, 1_000_004),
        subjectKey: stale,
        workspaceId: ctx.workspace.id,
        payload: {
          type: "status_report_update",
          updateId: old.id,
          subscriberId: 1_000_004,
        },
        attempts: 3,
        finalError: "left behind",
        diedAt: Math.floor(Date.now() / 1000),
      });

      const { statusReportUpdate: next } = await addStatusReportUpdate({
        ctx: c,
        input: {
          statusReportId: report.id,
          status: "monitoring",
          message: "m",
          notify: true,
        },
      });
      // SQLite hands the freed id to the next insert
      expect(next.id).toBe(old.id);

      const rows = await rowsFor(tx, "status_report_update", next);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "page_update.fanout",
        deliveryStatus: "pending",
        dedupKey: keyOf("status_report_update", next),
      });
      expect(
        await getPageUpdateDelivery({
          ctx: c,
          input: { type: "status_report_update", updateId: next.id },
        }),
      ).toEqual({
        state: "queued",
        delivered: 0,
        pending: 0,
        failed: 0,
        skipped: 0,
        canceled: 0,
        partial: false,
      });
    });
  });
});

describe("an update deleted and replaced at once", () => {
  // No backdating: the two updates normally share a creation second and so a
  // subject key. Only the forget in the delete keeps the next one sendable.
  test("the next update is queued again", async () => {
    // a second ticking over between the two inserts gives two keys: run again
    for (let attempt = 0; attempt < 3; attempt++) {
      const sharedKey = await withTestTransaction(async (tx) => {
        const c = { ...ctx, db: tx };
        const { report, added } = await reportWithTwoUpdates(c);
        await enqueueDeliveries(tx, "status_report_update", added);

        await deleteStatusReportUpdate({ ctx: c, input: { id: added.id } });
        await expectForgotten(tx, "status_report_update", added);

        const { statusReportUpdate: next } = await addStatusReportUpdate({
          ctx: c,
          input: {
            statusReportId: report.id,
            status: "monitoring",
            message: "m",
            notify: true,
          },
        });
        expect(next.id).toBe(added.id);
        if (
          keyOf("status_report_update", next) !==
          keyOf("status_report_update", added)
        ) {
          return false;
        }

        const rows = await rowsFor(tx, "status_report_update", next);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          kind: "page_update.fanout",
          deliveryStatus: "pending",
        });
        return true;
      });
      if (sharedKey) return;
    }
    throw new Error("the two updates never shared a creation second");
  });
});

describe("rollback", () => {
  const reportIds: number[] = [];
  const subjects: string[] = [];

  afterEach(async () => {
    if (subjects.length > 0) {
      await db.delete(outbox).where(inArray(outbox.subjectKey, subjects));
      await db
        .delete(outboxSummary)
        .where(inArray(outboxSummary.subjectKey, subjects));
      await db
        .delete(outboxDeadLetter)
        .where(inArray(outboxDeadLetter.subjectKey, subjects));
    }
    if (reportIds.length > 0) {
      await db.delete(statusReport).where(inArray(statusReport.id, reportIds));
    }
  });

  test("a delete that throws leaves the rows pending and the update in place", async () => {
    // committed, so a real transaction can roll back over it
    const { report, initialUpdate, added } = await withTransaction(ctx, (tx) =>
      reportWithTwoUpdates({ ...ctx, db: tx }),
    );
    reportIds.push(report.id);
    // both updates were published with `notify`; update ids are reused once
    // the report is gone, so every committed row must go with it
    for (const update of [initialUpdate, added]) {
      subjects.push(keyOf("status_report_update", update));
    }
    await withTransaction(ctx, (tx) =>
      enqueueDeliveries(tx, "status_report_update", added),
    );

    await expect(
      withTransaction(ctx, async (tx) => {
        await deleteStatusReportUpdate({
          ctx: { ...ctx, db: tx },
          input: { id: added.id },
        });
        await expectForgotten(tx, "status_report_update", added);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    const rows = await rowsFor(db, "status_report_update", added);
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.deliveryStatus).toBe("pending");
    expect(await summaryFor(db, "status_report_update", added)).toHaveLength(1);
    expect(await deadFor(db, "status_report_update", added)).toHaveLength(1);
    const update = await db
      .select({ id: statusReportUpdate.id })
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.id, added.id))
      .get();
    expect(update).toBeDefined();
  });
});
