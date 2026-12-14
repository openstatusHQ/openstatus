import { db, eq, inArray } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  outbox,
  outboxDeadLetter,
  outboxSummary,
  page,
  pageSubscriber,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import type { Scope } from "@openstatus/db/src/schema";
import { createStore } from "@openstatus/outbox";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { createWorkspaceFixture, makeUserCtx } from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import { ForbiddenError, NotFoundError } from "../../errors";
import {
  getPageUpdateDelivery,
  listPageUpdateDeliveries,
  listPageUpdateFailures,
} from "../delivery-status";
import { type PageUpdateType, pageUpdateSubjectKey } from "../kinds";

// Committed rows, not a test transaction: the store's prune writes with
// db.batch, which a transaction cannot run. Every update gets a fresh id, so
// its subject key is this suite's alone.

const TEST_PREFIX = "svc-page-update-delivery-test";

let ctx: ServiceContext;
let otherCtx: ServiceContext;
let pageId: number;
const subjects: string[] = [];
const subjectByUpdate = new Map<string, string>();
const reportIds: number[] = [];

function subjectOf(type: PageUpdateType, updateId: number): string {
  const key = subjectByUpdate.get(`${type}:${updateId}`);
  if (!key) throw new Error(`no update ${type}:${updateId} in this suite`);
  return key;
}

const store = createStore(db);
const now = () => Math.floor(Date.now() / 1000);

async function newReportUpdate(): Promise<number> {
  const report = await db
    .insert(statusReport)
    .values({
      workspaceId: ctx.workspace.id,
      pageId,
      title: `${TEST_PREFIX}-report`,
      status: "investigating",
    })
    .returning()
    .get();
  reportIds.push(report.id);
  const update = await db
    .insert(statusReportUpdate)
    .values({
      statusReportId: report.id,
      status: "investigating",
      date: new Date(),
      message: "m",
    })
    .returning()
    .get();
  const key = pageUpdateSubjectKey(
    "status_report_update",
    update.id,
    update.createdAt,
  );
  subjects.push(key);
  subjectByUpdate.set(`status_report_update:${update.id}`, key);
  return update.id;
}

async function newMaintenanceUpdate(): Promise<number> {
  const row = await db
    .insert(maintenance)
    .values({
      workspaceId: ctx.workspace.id,
      pageId,
      title: `${TEST_PREFIX}-maintenance`,
      message: "m",
      from: new Date(),
      to: new Date(Date.now() + 60 * 60 * 1000),
    })
    .returning()
    .get();
  const update = await db
    .insert(maintenanceUpdate)
    .values({ maintenanceId: row.id, message: "m", date: new Date() })
    .returning()
    .get();
  const key = pageUpdateSubjectKey(
    "maintenance_update",
    update.id,
    update.createdAt,
  );
  subjects.push(key);
  subjectByUpdate.set(`maintenance_update:${update.id}`, key);
  return update.id;
}

type Channel = "fanout" | "email" | "webhook" | "slack";

async function insertRow(args: {
  type?: PageUpdateType;
  updateId: number;
  channel: Channel;
  subscriberId?: number;
  outcome?: "delivered" | "skipped" | "canceled";
  settledAt?: number;
  workspaceId?: number;
}) {
  const type = args.type ?? "status_report_update";
  const subjectKey = subjectOf(type, args.updateId);
  const t = now();
  const [row] = await db
    .insert(outbox)
    .values({
      kind: `page_update.${args.channel}`,
      dedupKey: `${subjectKey}:${crypto.randomUUID()}`,
      subjectKey,
      workspaceId: args.workspaceId ?? ctx.workspace.id,
      payload:
        args.channel === "fanout"
          ? { type, updateId: args.updateId }
          : {
              type,
              updateId: args.updateId,
              subscriberId: args.subscriberId ?? 0,
            },
      deliveryStatus: args.outcome ? "settled" : "pending",
      outcome: args.outcome ?? null,
      nextAttemptAt: t,
      deadlineAt: t + 300,
      settledAt: args.outcome ? (args.settledAt ?? t) : null,
      createdAt: t,
    })
    .returning();
  if (!row) throw new Error("outbox insert returned no row");
  return row;
}

async function kill(row: Awaited<ReturnType<typeof insertRow>>, error: string) {
  await store.deadLetter([{ row, error }]);
}

async function subscriber(
  values: Partial<typeof pageSubscriber.$inferInsert> &
    Pick<typeof pageSubscriber.$inferInsert, "channelType">,
) {
  const row = await db
    .insert(pageSubscriber)
    .values({ pageId, source: "vendor", ...values })
    .returning()
    .get();
  return row.id;
}

const delivery = (
  updateId: number,
  type: PageUpdateType = "status_report_update",
) => getPageUpdateDelivery({ ctx, input: { type, updateId } });

beforeAll(async () => {
  const fixture = await createWorkspaceFixture("team");
  ctx = makeUserCtx(fixture.workspace, { userId: fixture.userId });
  const other = await createWorkspaceFixture("team");
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });
  const pageRow = await db
    .insert(page)
    .values({
      workspaceId: ctx.workspace.id,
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
  if (subjects.length > 0) {
    await db.delete(outbox).where(inArray(outbox.subjectKey, subjects));
    await db
      .delete(outboxDeadLetter)
      .where(inArray(outboxDeadLetter.subjectKey, subjects));
    await db
      .delete(outboxSummary)
      .where(inArray(outboxSummary.subjectKey, subjects));
  }
  if (reportIds.length > 0) {
    await db.delete(statusReport).where(inArray(statusReport.id, reportIds));
  }
  // cascades to maintenances and subscribers
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
});

describe("getPageUpdateDelivery", () => {
  test("none without any outbox row", async () => {
    const id = await newReportUpdate();
    expect(await delivery(id)).toEqual({
      state: "none",
      delivered: 0,
      pending: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      partial: false,
    });
  });

  test("queued while only the fan-out row is pending, which is no recipient", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "fanout" });
    expect(await delivery(id)).toEqual({
      state: "queued",
      delivered: 0,
      pending: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      partial: false,
    });
  });

  test("sending while a delivery row is pending", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "fanout", outcome: "delivered" });
    await insertRow({ updateId: id, channel: "email", outcome: "delivered" });
    await insertRow({ updateId: id, channel: "webhook" });
    expect(await delivery(id)).toMatchObject({
      state: "sending",
      delivered: 1,
      pending: 1,
    });
  });

  test("sending while the fan-out still expands after its first slice", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "fanout" });
    await insertRow({ updateId: id, channel: "email", outcome: "delivered" });
    expect(await delivery(id)).toMatchObject({
      state: "sending",
      delivered: 1,
      pending: 0,
    });
  });

  test("done once nothing is pending; the settled fan-out is not counted", async () => {
    const id = await newMaintenanceUpdate();
    const type = "maintenance_update";
    await insertRow({
      type,
      updateId: id,
      channel: "fanout",
      outcome: "delivered",
    });
    await insertRow({
      type,
      updateId: id,
      channel: "email",
      outcome: "delivered",
    });
    await insertRow({
      type,
      updateId: id,
      channel: "slack",
      outcome: "skipped",
    });
    await insertRow({
      type,
      updateId: id,
      channel: "webhook",
      outcome: "canceled",
    });
    await kill(
      await insertRow({ type, updateId: id, channel: "webhook" }),
      "410",
    );
    expect(await delivery(id, type)).toEqual({
      state: "done",
      delivered: 1,
      pending: 0,
      failed: 1,
      skipped: 1,
      canceled: 1,
      partial: false,
    });
  });

  test("a dead fan-out with no recipient rows is failed, not counted as a recipient", async () => {
    const id = await newReportUpdate();
    await kill(await insertRow({ updateId: id, channel: "fanout" }), "boom");
    expect(await delivery(id)).toEqual({
      state: "failed",
      delivered: 0,
      pending: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      partial: false,
    });
  });

  test("a dead fan-out stays failed once retention rolls it into the summary", async () => {
    const id = await newReportUpdate();
    await kill(await insertRow({ updateId: id, channel: "fanout" }), "boom");
    await db
      .update(outboxDeadLetter)
      .set({ diedAt: 1_000 })
      .where(
        eq(outboxDeadLetter.subjectKey, subjectOf("status_report_update", id)),
      );
    await store.pruneDeadLetters({ cutoff: 2_000, batch: 1000 });

    expect(
      await db
        .select()
        .from(outboxDeadLetter)
        .where(
          eq(
            outboxDeadLetter.subjectKey,
            subjectOf("status_report_update", id),
          ),
        )
        .all(),
    ).toHaveLength(0);
    expect(await delivery(id)).toMatchObject({
      state: "failed",
      delivered: 0,
      failed: 0,
    });
  });

  test("a fan-out that died after writing recipient rows is done but partial", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "email", outcome: "delivered" });
    await kill(await insertRow({ updateId: id, channel: "fanout" }), "boom");
    expect(await delivery(id)).toEqual({
      state: "done",
      delivered: 1,
      pending: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      partial: true,
    });
  });

  test("rows of another workspace under the same subject are not counted", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "fanout", outcome: "delivered" });
    await insertRow({ updateId: id, channel: "email", outcome: "delivered" });
    await insertRow({
      updateId: id,
      channel: "email",
      outcome: "delivered",
      workspaceId: otherCtx.workspace.id,
    });
    await kill(
      await insertRow({
        updateId: id,
        channel: "email",
        workspaceId: otherCtx.workspace.id,
      }),
      "bounced",
    );
    await db.insert(outboxSummary).values({
      subjectKey: subjectOf("status_report_update", id),
      kind: "page_update.email",
      workspaceId: otherCtx.workspace.id,
      delivered: 5,
      updatedAt: now(),
    });
    expect(await delivery(id)).toMatchObject({
      state: "done",
      delivered: 1,
      failed: 0,
    });
    expect(
      await listPageUpdateFailures({
        ctx,
        input: { type: "status_report_update", updateId: id },
      }),
    ).toEqual([]);
  });

  test("counts do not change when retention prunes into the summary", async () => {
    const id = await newReportUpdate();
    const old = 1_000;
    await insertRow({
      updateId: id,
      channel: "fanout",
      outcome: "delivered",
      settledAt: old,
    });
    await insertRow({
      updateId: id,
      channel: "email",
      outcome: "delivered",
      settledAt: old,
    });
    await insertRow({
      updateId: id,
      channel: "email",
      outcome: "delivered",
      settledAt: old,
    });
    await insertRow({
      updateId: id,
      channel: "email",
      outcome: "skipped",
      settledAt: old,
    });
    await insertRow({
      updateId: id,
      channel: "webhook",
      outcome: "delivered",
      settledAt: old,
    });
    const dying = await insertRow({ updateId: id, channel: "slack" });
    await kill(dying, "channel_not_found");
    const subjectKey = subjectOf("status_report_update", id);

    const expected = {
      state: "done",
      delivered: 3,
      pending: 0,
      failed: 1,
      skipped: 1,
      canceled: 0,
      partial: false,
    };
    expect(await delivery(id)).toEqual(expected);

    // only rows settled this long ago are pruned, so other suites keep theirs
    for (const kind of ["fanout", "email", "webhook"]) {
      await store.prune({
        kind: `page_update.${kind}`,
        cutoff: 2_000,
        batch: 1000,
      });
    }
    await db
      .update(outboxDeadLetter)
      .set({ diedAt: old })
      .where(eq(outboxDeadLetter.subjectKey, subjectKey));
    await store.pruneDeadLetters({ cutoff: 2_000, batch: 1000 });

    const left = await db
      .select()
      .from(outbox)
      .where(eq(outbox.subjectKey, subjectKey))
      .all();
    expect(left).toHaveLength(0);
    const summary = await db
      .select()
      .from(outboxSummary)
      .where(eq(outboxSummary.subjectKey, subjectKey))
      .all();
    expect(summary.map((s) => s.kind).sort()).toEqual([
      "page_update.email",
      "page_update.fanout",
      "page_update.slack",
      "page_update.webhook",
    ]);
    expect(await delivery(id)).toEqual(expected);
  });

  test("an update of another workspace is rejected", async () => {
    const id = await newReportUpdate();
    await insertRow({ updateId: id, channel: "fanout" });
    await expect(
      getPageUpdateDelivery({
        ctx: otherCtx,
        input: { type: "status_report_update", updateId: id },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      listPageUpdateFailures({
        ctx: otherCtx,
        input: { type: "status_report_update", updateId: id },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  test("a missing update is not found", async () => {
    await expect(delivery(2_000_000_000)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("a read-less API key is rejected", async () => {
    const id = await newReportUpdate();
    await expect(
      getPageUpdateDelivery({
        ctx: {
          ...ctx,
          actor: { type: "apiKey", keyId: "k", scopes: ["monitors:read"] },
        },
        input: { type: "status_report_update", updateId: id },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("listPageUpdateDeliveries", () => {
  test("every update of a timeline at once, keyed by id; another workspace's left out", async () => {
    const queued = await newReportUpdate();
    await insertRow({ updateId: queued, channel: "fanout" });
    const done = await newReportUpdate();
    await insertRow({
      updateId: done,
      channel: "fanout",
      outcome: "delivered",
    });
    await insertRow({ updateId: done, channel: "email", outcome: "delivered" });
    const untouched = await newReportUpdate();
    const foreign = await db
      .insert(statusReport)
      .values({
        workspaceId: otherCtx.workspace.id,
        title: `${TEST_PREFIX}-foreign`,
        status: "investigating",
      })
      .returning()
      .get();
    reportIds.push(foreign.id);
    const foreignUpdate = await db
      .insert(statusReportUpdate)
      .values({
        statusReportId: foreign.id,
        status: "investigating",
        date: new Date(),
        message: "m",
      })
      .returning()
      .get();

    const all = vi.spyOn(db, "all");
    const result = await listPageUpdateDeliveries({
      ctx,
      input: {
        type: "status_report_update",
        updateIds: [queued, done, untouched, foreignUpdate.id],
      },
    });
    // one read of the updates, one of the counts, whatever their number
    expect(all.mock.calls.length).toBeLessThanOrEqual(2);
    all.mockRestore();

    expect([...result.keys()].sort((a, b) => a - b)).toEqual(
      [queued, done, untouched].sort((a, b) => a - b),
    );
    expect(result.get(queued)?.state).toBe("queued");
    expect(result.get(done)).toMatchObject({ state: "done", delivered: 1 });
    expect(result.get(untouched)?.state).toBe("none");
  });

  test("a long timeline is read in chunks of 200 ids", async () => {
    const first = await newReportUpdate();
    await insertRow({ updateId: first, channel: "fanout" });
    const last = await newReportUpdate();
    await insertRow({ updateId: last, channel: "email", outcome: "delivered" });
    // ids no update has, between the two, so they land in different chunks
    const missing = Array.from({ length: 1_998 }, (_, i) => 2_000_000_000 + i);

    const all = vi.spyOn(db, "all");
    const result = await listPageUpdateDeliveries({
      ctx,
      input: {
        type: "status_report_update",
        updateIds: [first, ...missing, last],
      },
    });
    // one count read per chunk that found an update, never more than ten
    expect(all.mock.calls.length).toBeLessThanOrEqual(10);
    all.mockRestore();

    expect([...result.keys()].sort((a, b) => a - b)).toEqual([first, last]);
    expect(result.get(first)?.state).toBe("queued");
    expect(result.get(last)).toMatchObject({ state: "done", delivered: 1 });
  });

  test("more than 2,000 ids are rejected", async () => {
    await expect(
      listPageUpdateDeliveries({
        ctx,
        input: {
          type: "status_report_update",
          updateIds: Array.from({ length: 2_001 }, (_, i) => i + 1),
        },
      }),
    ).rejects.toThrow();
  });
});

describe("listPageUpdateFailures", () => {
  test("channel, recipient and final error; a deleted subscriber reads null", async () => {
    const id = await newReportUpdate();
    const email = await subscriber({
      channelType: "email",
      email: `${TEST_PREFIX}@example.com`,
    });
    const webhook = await subscriber({
      channelType: "webhook",
      webhookUrl: "https://hooks.example.com/secret/path?token=abc",
    });
    const slack = await subscriber({
      channelType: "slack",
      slackChannelId: `C${crypto.randomUUID().slice(0, 8)}`,
      channelConfig: JSON.stringify({ teamId: "T1", channelName: "incidents" }),
    });
    const removed = await subscriber({
      channelType: "email",
      email: `${TEST_PREFIX}-removed@example.com`,
    });

    await insertRow({ updateId: id, channel: "fanout", outcome: "delivered" });
    await kill(
      await insertRow({ updateId: id, channel: "email", subscriberId: email }),
      "bounced",
    );
    await kill(
      await insertRow({
        updateId: id,
        channel: "webhook",
        subscriberId: webhook,
      }),
      "HTTP 500",
    );
    await kill(
      await insertRow({ updateId: id, channel: "slack", subscriberId: slack }),
      "channel_not_found",
    );
    await kill(
      await insertRow({
        updateId: id,
        channel: "email",
        subscriberId: removed,
      }),
      "deadline passed",
    );
    await db.delete(pageSubscriber).where(eq(pageSubscriber.id, removed));

    const failures = await listPageUpdateFailures({
      ctx,
      input: { type: "status_report_update", updateId: id },
    });
    const byError = new Map(failures.map((f) => [f.finalError, f]));
    expect(failures).toHaveLength(4);
    expect(byError.get("bounced")).toMatchObject({
      channel: "email",
      recipient: `${TEST_PREFIX}@example.com`,
      attempts: 0,
    });
    expect(byError.get("HTTP 500")).toMatchObject({
      channel: "webhook",
      recipient: "hooks.example.com",
    });
    expect(byError.get("channel_not_found")).toMatchObject({
      channel: "slack",
      recipient: "#incidents",
    });
    expect(byError.get("deadline passed")).toMatchObject({
      channel: "email",
      recipient: null,
    });
    expect(byError.get("bounced")?.diedAt).toBeInstanceOf(Date);

    const limited = await listPageUpdateFailures({
      ctx,
      input: { type: "status_report_update", updateId: id, limit: 2 },
    });
    expect(limited).toHaveLength(2);
  });

  test("recipients need subscribers:read; a subscriber of another workspace reads null", async () => {
    const id = await newReportUpdate();
    const email = await subscriber({
      channelType: "email",
      email: `${TEST_PREFIX}-scoped@example.com`,
    });
    const foreignPage = await db
      .insert(page)
      .values({
        workspaceId: otherCtx.workspace.id,
        title: `${TEST_PREFIX}-foreign-page`,
        description: "test page",
        slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
        customDomain: "",
      })
      .returning()
      .get();
    const foreign = await db
      .insert(pageSubscriber)
      .values({
        pageId: foreignPage.id,
        source: "vendor",
        channelType: "email",
        email: `${TEST_PREFIX}-foreign@example.com`,
      })
      .returning()
      .get();
    await kill(
      await insertRow({ updateId: id, channel: "email", subscriberId: email }),
      "bounced",
    );
    await kill(
      await insertRow({
        updateId: id,
        channel: "email",
        subscriberId: foreign.id,
      }),
      "foreign",
    );

    const asKey = (scopes: Scope[]) =>
      listPageUpdateFailures({
        ctx: {
          ...ctx,
          actor: {
            type: "apiKey",
            keyId: "k",
            scopes,
          },
        },
        input: { type: "status_report_update", updateId: id },
      });

    const withoutScope = await asKey(["incidents:read"]);
    expect(withoutScope).toHaveLength(2);
    for (const failure of withoutScope) expect(failure.recipient).toBeNull();

    const withScope = new Map(
      (await asKey(["incidents:read", "subscribers:read"])).map((f) => [
        f.finalError,
        f.recipient,
      ]),
    );
    expect(withScope.get("bounced")).toBe(`${TEST_PREFIX}-scoped@example.com`);
    expect(withScope.get("foreign")).toBeNull();

    await db.delete(page).where(eq(page.id, foreignPage.id));
  });

  test.each([0, 201, 1.5])("a limit of %s is rejected", async (limit) => {
    const id = await newReportUpdate();
    await expect(
      listPageUpdateFailures({
        ctx,
        input: { type: "status_report_update", updateId: id, limit },
      }),
    ).rejects.toThrow();
  });

  test("the fan-out's dead letter is listed with its error and no recipient", async () => {
    const id = await newReportUpdate();
    await kill(
      await insertRow({ updateId: id, channel: "fanout" }),
      "SQLITE_BUSY",
    );
    const failures = await listPageUpdateFailures({
      ctx,
      input: { type: "status_report_update", updateId: id },
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({
      channel: "fanout",
      recipient: null,
      finalError: "SQLITE_BUSY",
    });
  });
});
