import { db, eq, like } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  outbox,
  page,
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
import { enqueuePageUpdateFanoutIfCurrent } from "../../page-update/enqueue";
import { pageUpdateSubjectKey } from "../../page-update/kinds";
import { addMaintenanceUpdate } from "../add-update";
import { createMaintenance } from "../create";
import { notifyMaintenance } from "../notify";

const { dispatchMaintenanceUpdate } = vi.hoisted(() => ({
  dispatchMaintenanceUpdate: vi.fn(async (_id: number) => {}),
}));
vi.mock("@openstatus/subscriptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/subscriptions")>()),
  dispatchMaintenanceUpdate,
}));

const TEST_PREFIX = "svc-maintenance-outbox-test";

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
      .where(like(outbox.subjectKey, `maintenance_update:${updateId}:%`))
      .all()
  );
}

function create(c: ServiceContext, notify?: boolean) {
  const from = new Date(Date.now() + 60 * 60 * 1000);
  return createMaintenance({
    ctx: c,
    input: {
      title: `${TEST_PREFIX}-maintenance`,
      message: "m",
      from,
      to: new Date(from.getTime() + 60 * 60 * 1000),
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
      slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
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
  dispatchMaintenanceUpdate.mockClear();
  setFlag(false);
});

afterEach(() => {
  setFlag(false);
});

describe("flag on", () => {
  beforeEach(() => setFlag(true));

  test("createMaintenance with notify writes one fan-out row", async () => {
    await withTestTransaction(async (tx) => {
      const { initialUpdate } = await create({ ...ctx, db: tx }, true);

      const rows = await rowsFor(tx, initialUpdate.id);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row).toMatchObject({
        kind: "page_update.fanout",
        dedupKey: pageUpdateSubjectKey(
          "maintenance_update",
          initialUpdate.id,
          initialUpdate.createdAt,
        ),
        subjectKey: pageUpdateSubjectKey(
          "maintenance_update",
          initialUpdate.id,
          initialUpdate.createdAt,
        ),
        orderingKey: `page:${pageId}`,
        workspaceId: ctx.workspace.id,
        payload: { type: "maintenance_update", updateId: initialUpdate.id },
        deliveryStatus: "pending",
      });
      expect(row?.deadlineAt).toBe((row?.createdAt ?? 0) + 6 * 60 * 60);
    });
  });

  test("addMaintenanceUpdate with notify writes one row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { maintenance: record } = await create(c);

      const added = await addMaintenanceUpdate({
        ctx: c,
        input: { maintenanceId: record.id, message: "m", notify: true },
      });

      const [row] = await rowsFor(tx, added.id);
      expect(row?.payload).toEqual({
        type: "maintenance_update",
        updateId: added.id,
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

  test("a maintenance without a page writes no row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { maintenance: record } = await create(c);
      await tx
        .update(maintenance)
        .set({ pageId: null })
        .where(eq(maintenance.id, record.id))
        .run();

      const added = await addMaintenanceUpdate({
        ctx: c,
        input: { maintenanceId: record.id, message: "m", notify: true },
      });
      expect(await rowsFor(tx, added.id)).toHaveLength(0);

      const notified = await notifyMaintenance({
        ctx: c,
        input: { maintenanceUpdateId: added.id },
      });
      expect(notified).toBe(false);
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
      .select({ id: maintenanceUpdate.id })
      .from(maintenanceUpdate)
      .where(eq(maintenanceUpdate.id, updateId ?? 0))
      .get();
    expect(update).toBeUndefined();
  });

  test("notifyMaintenance after the mutation keeps one row and does not dispatch", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c, true);

      const notified = await notifyMaintenance({
        ctx: c,
        input: { maintenanceUpdateId: initialUpdate.id },
      });

      expect(notified).toBe(true);
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(1);
      expect(dispatchMaintenanceUpdate).not.toHaveBeenCalled();
    });
  });

  test("notifyMaintenance alone enqueues the row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c);

      await notifyMaintenance({
        ctx: c,
        input: { maintenanceUpdateId: initialUpdate.id },
      });

      const rows = await rowsFor(tx, initialUpdate.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.orderingKey).toBe(`page:${pageId}`);
      expect(dispatchMaintenanceUpdate).not.toHaveBeenCalled();
    });
  });

  test("an update that changed or went since it was read is not enqueued", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c);
      const enqueueAs = (update: { id: number; createdAt: Date | null }) =>
        enqueuePageUpdateFanoutIfCurrent({
          tx,
          ctx: c,
          type: "maintenance_update",
          update,
          pageId,
        });

      // read before a delete and a new update took the id
      expect(
        await enqueueAs({ id: initialUpdate.id, createdAt: new Date(1_000) }),
      ).toBe(false);
      expect(await enqueueAs({ id: 2_000_000_000, createdAt: null })).toBe(
        false,
      );
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);

      expect(await enqueueAs(initialUpdate)).toBe(true);
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(1);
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

  test("notifyMaintenance dispatches inline", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { initialUpdate } = await create(c, true);

      const notified = await notifyMaintenance({
        ctx: c,
        input: { maintenanceUpdateId: initialUpdate.id },
      });

      expect(notified).toBe(true);
      expect(dispatchMaintenanceUpdate).toHaveBeenCalledExactlyOnceWith(
        initialUpdate.id,
      );
      expect(await rowsFor(tx, initialUpdate.id)).toHaveLength(0);
    });
  });
});
