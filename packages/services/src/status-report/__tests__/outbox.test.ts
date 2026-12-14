import { db, eq, like } from "@openstatus/db";
import {
  outbox,
  page,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import {
  afterAll,
  afterEach,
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
import { type DB, type ServiceContext, withTransaction } from "../../context";
import { pageUpdateSubjectKey } from "../../page-update/kinds";
import { addStatusReportUpdate } from "../add-update";
import { createStatusReport } from "../create";
import { notifyStatusReport } from "../notify";
import { resolveStatusReport } from "../resolve";

const { dispatchStatusReportUpdate } = vi.hoisted(() => ({
  dispatchStatusReportUpdate: vi.fn(async (_id: number) => {}),
}));
vi.mock("@openstatus/subscriptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/subscriptions")>()),
  dispatchStatusReportUpdate,
}));

const TEST_PREFIX = "svc-status-report-outbox-test";

let ctx: ServiceContext;
let pageId: number;

const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;

function setFlag(on: boolean) {
  if (on) processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";
  else delete processEnv.OPENSTATUS_FEATURES;
}

function withoutSubscribers(c: ServiceContext): ServiceContext {
  return {
    ...c,
    workspace: {
      ...c.workspace,
      limits: { ...c.workspace.limits, "status-subscribers": false },
    },
  };
}

function rowsFor(tx: DB, updateId: number) {
  return (
    tx
      .select()
      .from(outbox)
      // every instance of the id: the key also holds the creation second
      .where(like(outbox.subjectKey, `status_report_update:${updateId}:%`))
      .all()
  );
}

function create(c: ServiceContext, notify?: boolean) {
  return createStatusReport({
    ctx: c,
    input: {
      title: `${TEST_PREFIX}-report`,
      status: "investigating",
      message: "m",
      date: new Date(),
      pageId,
      pageComponentIds: [],
      notify,
    },
  });
}

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
  const pageRow = await db
    .insert(page)
    .values({
      workspaceId: workspace.id,
      title: `${TEST_PREFIX}-page`,
      description: "test page",
      slug: `${TEST_PREFIX}-page-slug`,
      customDomain: "",
    })
    .returning()
    .get();
  pageId = pageRow.id;
});

afterAll(async () => {
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

beforeEach(() => {
  dispatchStatusReportUpdate.mockClear();
});

afterEach(() => {
  setFlag(false);
});

describe("flag on", () => {
  beforeEach(() => setFlag(true));

  test("createStatusReport with notify writes one fan-out row", async () => {
    await withTestTransaction(async (tx) => {
      const { initialUpdate } = await create({ ...ctx, db: tx }, true);

      const rows = await rowsFor(tx, initialUpdate.id);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row).toMatchObject({
        kind: "page_update.fanout",
        dedupKey: pageUpdateSubjectKey(
          "status_report_update",
          initialUpdate.id,
          initialUpdate.createdAt,
        ),
        subjectKey: pageUpdateSubjectKey(
          "status_report_update",
          initialUpdate.id,
          initialUpdate.createdAt,
        ),
        orderingKey: `page:${pageId}`,
        workspaceId: ctx.workspace.id,
        payload: { type: "status_report_update", updateId: initialUpdate.id },
        deliveryStatus: "pending",
      });
      expect(row?.deadlineAt).toBe((row?.createdAt ?? 0) + 6 * 60 * 60);
    });
  });

  test("addStatusReportUpdate and resolveStatusReport with notify write one row each", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { statusReport: report } = await create(c);

      const { statusReportUpdate: added } = await addStatusReportUpdate({
        ctx: c,
        input: {
          statusReportId: report.id,
          status: "identified",
          message: "m",
          notify: true,
        },
      });
      const { statusReportUpdate: resolved } = await resolveStatusReport({
        ctx: c,
        input: { statusReportId: report.id, message: "m", notify: true },
      });

      expect(await rowsFor(tx, added.id)).toHaveLength(1);
      const [row] = await rowsFor(tx, resolved.id);
      expect(row?.payload).toEqual({
        type: "status_report_update",
        updateId: resolved.id,
      });
    });
  });

  test("without notify no row is written", async () => {
    await withTestTransaction(async (tx) => {
      const { initialUpdate } = await create({ ...ctx, db: tx });
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);
    });
  });

  test("a plan without subscribers writes no row", async () => {
    await withTestTransaction(async (tx) => {
      const { initialUpdate } = await create(
        withoutSubscribers({ ...ctx, db: tx }),
        true,
      );
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);
    });
  });

  test("a report without a page writes no row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { statusReport: report } = await create(c);
      await tx
        .update(statusReport)
        .set({ pageId: null })
        .where(eq(statusReport.id, report.id))
        .run();

      const { statusReportUpdate: added } = await addStatusReportUpdate({
        ctx: c,
        input: {
          statusReportId: report.id,
          status: "identified",
          message: "m",
          notify: true,
        },
      });
      expect(await rowsFor(tx, added.id)).toHaveLength(0);
    });
  });

  test("the row commits with the update or not at all", async () => {
    let updateId: number | undefined;
    await expect(
      // a real transaction (busy-retried), not the rolled-back test one
      withTransaction(ctx, async (tx) => {
        const { initialUpdate } = await create({ ...ctx, db: tx }, true);
        updateId = initialUpdate.id;
        expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(1);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    expect(updateId).toBeDefined();
    expect(await rowsFor(db, updateId ?? 0)).toHaveLength(0);
    const update = await db
      .select({ id: statusReportUpdate.id })
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.id, updateId ?? 0))
      .get();
    expect(update).toBeUndefined();
  });

  test("notifyStatusReport after the mutation keeps one row and does not dispatch", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c, true);

      const notified = await notifyStatusReport({
        ctx: c,
        input: { statusReportUpdateId: initialUpdate.id },
      });

      expect(notified).toBe(true);
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(1);
      expect(dispatchStatusReportUpdate).not.toHaveBeenCalled();
    });
  });

  test("notifyStatusReport alone enqueues the row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c);

      await notifyStatusReport({
        ctx: c,
        input: { statusReportUpdateId: initialUpdate.id },
      });

      const rows = await rowsFor(tx, initialUpdate.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.orderingKey).toBe(`page:${pageId}`);
      expect(dispatchStatusReportUpdate).not.toHaveBeenCalled();
    });
  });
});

describe("flag off", () => {
  test("notify is accepted and ignored", async () => {
    await withTestTransaction(async (tx) => {
      const { initialUpdate } = await create({ ...ctx, db: tx }, true);
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);
    });
  });

  test("notifyStatusReport dispatches inline", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c, true);

      const notified = await notifyStatusReport({
        ctx: c,
        input: { statusReportUpdateId: initialUpdate.id },
      });

      expect(notified).toBe(true);
      expect(dispatchStatusReportUpdate).toHaveBeenCalledExactlyOnceWith(
        initialUpdate.id,
      );
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);
    });
  });
});
