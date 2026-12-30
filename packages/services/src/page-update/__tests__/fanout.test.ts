import { eq, inArray } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  outbox,
  outboxDeadLetter,
  page,
  pageComponent,
  pageSubscriber,
  pageSubscriberToPageComponent,
  statusReport,
  statusReportUpdate,
  statusReportsToPageComponents,
} from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test, vi } from "vitest";

import {
  createWorkspaceFixture,
  withTestTransaction,
} from "../../../test/helpers";
import type { DrizzleTx } from "../../context";
import { fanOutPageUpdate } from "../fanout";
import {
  pageUpdateEmail,
  pageUpdateSlack,
  pageUpdateSubjectKey,
  pageUpdateWebhook,
  subscriberDedupKey,
  subscriberOrderingKey,
} from "../kinds";

const TEST_PREFIX = "svc-page-update-fanout-test";

let workspaceId: number;

beforeAll(async () => {
  const { workspace } = await createWorkspaceFixture("team");
  workspaceId = workspace.id;
});

type Seed = Awaited<ReturnType<typeof seed>>;

/**
 * A page with two components; a report on component A; a maintenance on no
 * component; and subscribers covering every filter case.
 */
async function seed(tx: DrizzleTx) {
  const pageRow = await tx
    .insert(page)
    .values({
      workspaceId,
      title: `${TEST_PREFIX}-page`,
      description: "test page",
      slug: `${TEST_PREFIX}-${Math.random().toString(36).slice(2)}`,
      customDomain: "",
    })
    .returning()
    .get();
  const pageId = pageRow.id;
  const [componentA, componentB] = await tx
    .insert(pageComponent)
    .values(
      ["a", "b"].map((n) => ({
        workspaceId,
        pageId,
        type: "static" as const,
        name: `${TEST_PREFIX}-${n}`,
      })),
    )
    .returning();

  const report = await tx
    .insert(statusReport)
    .values({ workspaceId, pageId, title: "Outage", status: "investigating" })
    .returning()
    .get();
  await tx
    .insert(statusReportsToPageComponents)
    .values({ statusReportId: report.id, pageComponentId: componentA.id });
  const reportUpdate = await tx
    .insert(statusReportUpdate)
    .values({
      statusReportId: report.id,
      status: "investigating",
      message: "looking",
      date: new Date(),
    })
    .returning()
    .get();

  const window = await tx
    .insert(maintenance)
    .values({
      workspaceId,
      pageId,
      title: "Upgrade",
      message: "m",
      from: new Date(),
      to: new Date(Date.now() + 3_600_000),
    })
    .returning()
    .get();
  const windowUpdate = await tx
    .insert(maintenanceUpdate)
    .values({ maintenanceId: window.id, message: "m", date: new Date() })
    .returning()
    .get();

  const accepted = new Date();
  const sub = async (
    values: Partial<typeof pageSubscriber.$inferInsert>,
    componentIds: number[] = [],
  ) => {
    const row = await tx
      .insert(pageSubscriber)
      .values({ pageId, source: "vendor", acceptedAt: accepted, ...values })
      .returning()
      .get();
    if (componentIds.length > 0) {
      await tx.insert(pageSubscriberToPageComponent).values(
        componentIds.map((pageComponentId) => ({
          pageSubscriberId: row.id,
          pageComponentId,
        })),
      );
    }
    return row.id;
  };

  const subs = {
    email: await sub({ channelType: "email", email: "page@example.com" }),
    webhook: await sub({
      channelType: "webhook",
      webhookUrl: "https://hooks.example.com/x",
    }),
    slack: await sub({
      channelType: "slack",
      slackChannelId: "C1",
      channelConfig: JSON.stringify({ teamId: "T1", channelId: "C1" }),
    }),
    componentA: await sub({ channelType: "email", email: "a@example.com" }, [
      componentA.id,
    ]),
    componentB: await sub({ channelType: "email", email: "b@example.com" }, [
      componentB.id,
    ]),
    unaccepted: await sub({
      channelType: "email",
      email: "pending@example.com",
      acceptedAt: null,
    }),
    unsubscribed: await sub({
      channelType: "email",
      email: "gone@example.com",
      unsubscribedAt: new Date(),
    }),
  };

  return {
    pageId,
    reportUpdateId: reportUpdate.id,
    reportSubject: pageUpdateSubjectKey(
      "status_report_update",
      reportUpdate.id,
      reportUpdate.createdAt,
    ),
    windowUpdateId: windowUpdate.id,
    windowSubject: pageUpdateSubjectKey(
      "maintenance_update",
      windowUpdate.id,
      windowUpdate.createdAt,
    ),
    reportId: report.id,
    componentBId: componentB.id,
    subs,
  };
}

function rowsFor(tx: DrizzleTx, subjectKey: string) {
  return tx
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, subjectKey))
    .orderBy(outbox.id)
    .all();
}

function fanOutReport(tx: DrizzleTx, s: Seed, sliceSize?: number) {
  return fanOutPageUpdate({
    type: "status_report_update",
    updateId: s.reportUpdateId,
    subjectKey: s.reportSubject,
    sliceSize,
    db: tx,
  });
}

describe("fanOutPageUpdate", () => {
  test("writes one row per matching subscriber, with the channel's kind and lane", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const result = await fanOutReport(tx, s);
      expect(result).toEqual({
        status: "done",
        inserted: 4,
        lanes: ["hooks", "subscribers"],
      });

      const subject = s.reportSubject;
      const rows = await rowsFor(tx, subject);
      const now = Math.floor(Date.now() / 1000);
      expect(
        rows.map((r) => [
          (r.payload as { subscriberId: number }).subscriberId,
          r.kind,
        ]),
      ).toEqual([
        [s.subs.email, pageUpdateEmail.kind],
        [s.subs.webhook, pageUpdateWebhook.kind],
        [s.subs.slack, pageUpdateSlack.kind],
        [s.subs.componentA, pageUpdateEmail.kind],
      ]);

      for (const row of rows) {
        const subscriberId = (row.payload as { subscriberId: number })
          .subscriberId;
        expect(row.dedupKey).toBe(subscriberDedupKey(subject, subscriberId));
        expect(row.orderingKey).toBe(subscriberOrderingKey(subscriberId));
        expect(row.workspaceId).toBe(workspaceId);
        expect(row.deliveryStatus).toBe("pending");
        // the database's clock, not the worker's
        expect(Math.abs(row.createdAt - now)).toBeLessThanOrEqual(5);
        expect(row.nextAttemptAt).toBe(row.createdAt);
        expect(row.deadlineAt).toBe(
          row.createdAt + pageUpdateEmail.deadlineSeconds,
        );
        // ids only: no address, URL or rendered text
        expect(row.payload).toEqual({
          type: "status_report_update",
          updateId: s.reportUpdateId,
          subscriberId,
        });
      }
    });
  });

  test("a re-run inserts nothing", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await fanOutReport(tx, s);
      expect(await fanOutReport(tx, s, 2)).toEqual({
        status: "done",
        inserted: 0,
        lanes: [],
      });
      expect(await rowsFor(tx, s.reportSubject)).toHaveLength(4);
    });
  });

  test("a re-run does not write a recipient again once it was dead-lettered", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await fanOutReport(tx, s);
      const [dying] = await rowsFor(tx, s.reportSubject);
      if (!dying) throw new Error("no row");
      await tx.insert(outboxDeadLetter).values({
        outboxId: dying.id,
        kind: dying.kind,
        dedupKey: dying.dedupKey,
        orderingKey: dying.orderingKey,
        subjectKey: dying.subjectKey,
        workspaceId: dying.workspaceId,
        payload: dying.payload,
        attempts: 3,
        finalError: "bounced",
        diedAt: dying.createdAt,
      });
      await tx.delete(outbox).where(eq(outbox.id, dying.id));

      expect(await fanOutReport(tx, s)).toEqual({
        status: "done",
        inserted: 0,
        lanes: [],
      });
      expect(await rowsFor(tx, s.reportSubject)).toHaveLength(3);
    });
  });

  test("a row for a deleted update whose id was reused writes nothing", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      // the same id, created another second: what a reused id looks like
      const stale = pageUpdateSubjectKey(
        "status_report_update",
        s.reportUpdateId,
        new Date(0),
      );
      expect(
        await fanOutPageUpdate({
          type: "status_report_update",
          updateId: s.reportUpdateId,
          subjectKey: stale,
          db: tx,
        }),
      ).toEqual({ status: "gone", reason: "update_gone" });
      expect(await rowsFor(tx, stale)).toHaveLength(0);
      expect(await rowsFor(tx, s.reportSubject)).toHaveLength(0);
    });
  });

  test("slices by id range and writes the same rows at any slice size", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const all = vi.spyOn(tx, "all");
      // 7 subscribers at 3 per slice: 3 + 3 + 1, one INSERT each
      const result = await fanOutReport(tx, s, 3);
      expect(all).toHaveBeenCalledTimes(3);
      all.mockRestore();
      expect(result).toMatchObject({ status: "done", inserted: 4 });

      const subject = s.reportSubject;
      const viaSlices = (await rowsFor(tx, subject)).map((r) => r.dedupKey);
      await tx.delete(outbox).where(eq(outbox.subjectKey, subject));
      await fanOutReport(tx, s, 1);
      const oneByOne = (await rowsFor(tx, subject)).map((r) => r.dedupKey);
      expect(oneByOne).toEqual(viaSlices);
    });
  });

  test("a slice size that divides the subscribers exactly ends on an empty read", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const result = await fanOutReport(tx, s, 7);
      expect(result).toMatchObject({ status: "done", inserted: 4 });
    });
  });

  test("an update with no components reaches whole-page subscribers only", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const result = await fanOutPageUpdate({
        type: "maintenance_update",
        updateId: s.windowUpdateId,
        subjectKey: s.windowSubject,
        db: tx,
      });
      expect(result).toMatchObject({ status: "done", inserted: 3 });
      const rows = await rowsFor(tx, s.windowSubject);
      expect(
        rows.map((r) => (r.payload as { subscriberId: number }).subscriberId),
      ).toEqual([s.subs.email, s.subs.webhook, s.subs.slack]);
    });
  });

  test("component B subscribers join when the report gains component B", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await tx.insert(statusReportsToPageComponents).values({
        statusReportId: s.reportId,
        pageComponentId: s.componentBId,
      });
      expect(await fanOutReport(tx, s)).toMatchObject({ inserted: 5 });
    });
  });

  test("only email subscribers: only the subscribers lane", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      await tx
        .delete(pageSubscriber)
        .where(inArray(pageSubscriber.id, [s.subs.webhook, s.subs.slack]));
      expect(await fanOutReport(tx, s)).toEqual({
        status: "done",
        inserted: 2,
        lanes: ["subscribers"],
      });
    });
  });

  test("gone when the update or its page no longer exists", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      expect(
        await fanOutPageUpdate({
          type: "status_report_update",
          updateId: 2_000_000_000,
          subjectKey: "status_report_update:2000000000:0",
          db: tx,
        }),
      ).toEqual({ status: "gone", reason: "update_not_found" });

      await tx
        .update(statusReport)
        .set({ pageId: null })
        .where(eq(statusReport.id, s.reportId));
      expect(await fanOutReport(tx, s)).toEqual({
        status: "gone",
        reason: "page_not_found",
      });
      await tx
        .update(maintenance)
        .set({ pageId: null })
        .where(eq(maintenance.pageId, s.pageId));
      expect(
        await fanOutPageUpdate({
          type: "maintenance_update",
          updateId: s.windowUpdateId,
          subjectKey: s.windowSubject,
          db: tx,
        }),
      ).toEqual({ status: "gone", reason: "page_not_found" });
    });
  });
});
