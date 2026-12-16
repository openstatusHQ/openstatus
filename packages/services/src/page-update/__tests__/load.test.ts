import { eq } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  page,
  pageComponent,
  pageSubscriber,
  statusReport,
  statusReportUpdate,
  statusReportsToPageComponents,
} from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  withTestTransaction,
} from "../../../test/helpers";
import type { DrizzleTx } from "../../context";
import { type PageUpdateDeliveryPayload, pageUpdateSubjectKey } from "../kinds";
import { loadPageUpdateDeliveries, resolvePageUpdateDelivery } from "../load";

const TEST_PREFIX = "svc-page-update-load-test";
// later than every subscriber the tests seed
const ROW_CREATED_AT = Math.floor(Date.now() / 1000) + 60;

let workspaceId: number;
let otherWorkspaceId: number;

beforeAll(async () => {
  const { workspace } = await createWorkspaceFixture("team");
  workspaceId = workspace.id;
  const other = await createWorkspaceFixture("team");
  otherWorkspaceId = other.workspace.id;
});

async function seed(tx: DrizzleTx) {
  const pageRow = await tx
    .insert(page)
    .values({
      workspaceId,
      title: "Acme Status",
      description: "test page",
      slug: `${TEST_PREFIX}-${Math.random().toString(36).slice(2)}`,
      customDomain: "status.acme.test",
    })
    .returning()
    .get();
  const component = await tx
    .insert(pageComponent)
    .values({
      workspaceId,
      pageId: pageRow.id,
      type: "static",
      name: "API",
    })
    .returning()
    .get();
  const report = await tx
    .insert(statusReport)
    .values({
      workspaceId,
      pageId: pageRow.id,
      title: "Outage",
      status: "investigating",
    })
    .returning()
    .get();
  await tx
    .insert(statusReportsToPageComponents)
    .values({ statusReportId: report.id, pageComponentId: component.id });
  const reportUpdate = await tx
    .insert(statusReportUpdate)
    .values({
      statusReportId: report.id,
      status: "identified",
      message: "found it",
      date: new Date("2026-01-01T10:00:00Z"),
    })
    .returning()
    .get();
  const from = new Date("2026-02-01T10:00:00Z");
  const to = new Date("2026-02-01T12:00:00Z");
  const window = await tx
    .insert(maintenance)
    .values({
      workspaceId,
      pageId: pageRow.id,
      title: "Upgrade",
      message: "m",
      from,
      to,
    })
    .returning()
    .get();
  const windowUpdate = await tx
    .insert(maintenanceUpdate)
    .values({
      maintenanceId: window.id,
      message: "upgrading",
      date: new Date("2026-01-20T10:00:00Z"),
    })
    .returning()
    .get();

  const sub = async (values: Partial<typeof pageSubscriber.$inferInsert>) =>
    (
      await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          source: "vendor",
          acceptedAt: new Date(),
          ...values,
        })
        .returning()
        .get()
    ).id;

  return {
    pageId: pageRow.id,
    componentId: component.id,
    reportUpdateId: reportUpdate.id,
    reportSubject: pageUpdateSubjectKey(
      "status_report_update",
      reportUpdate.id,
      reportUpdate.createdAt,
    ),
    reportId: report.id,
    windowUpdateId: windowUpdate.id,
    windowSubject: pageUpdateSubjectKey(
      "maintenance_update",
      windowUpdate.id,
      windowUpdate.createdAt,
    ),
    windowId: window.id,
    from,
    to,
    subs: {
      email: await sub({
        channelType: "email",
        email: "reader@example.com",
        token: "tok-1",
      }),
      webhook: await sub({
        channelType: "webhook",
        webhookUrl: "https://hooks.example.com/x",
        channelConfig: JSON.stringify({ headers: [{ key: "X", value: "1" }] }),
      }),
      slack: await sub({
        channelType: "slack",
        slackChannelId: "C1",
        channelConfig: JSON.stringify({ teamId: "T1", channelId: "C1" }),
      }),
      unsubscribed: await sub({
        channelType: "email",
        email: "left@example.com",
        unsubscribedAt: new Date(),
      }),
    },
  };
}

describe("loadPageUpdateDeliveries", () => {
  test("reads the updates and subscribers of a claim", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const report = (subscriberId: number): PageUpdateDeliveryPayload => ({
        type: "status_report_update",
        updateId: s.reportUpdateId,
        subscriberId,
      });
      const rows = [
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.reportSubject,
          payload: report(s.subs.email),
        },
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.reportSubject,
          payload: report(s.subs.webhook),
        },
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.windowSubject,
          payload: {
            type: "maintenance_update" as const,
            updateId: s.windowUpdateId,
            subscriberId: s.subs.slack,
          },
        },
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.reportSubject,
          payload: report(s.subs.unsubscribed),
        },
      ];

      const deps = await loadPageUpdateDeliveries({ rows, db: tx });

      expect([...deps.updates.keys()].sort()).toEqual(
        [s.windowSubject, s.reportSubject].sort(),
      );
      expect(deps.updates.get(s.reportSubject)).toMatchObject({
        id: s.reportId,
        pageId: s.pageId,
        title: "Outage",
        status: "identified",
        message: "found it",
        updateId: s.reportUpdateId,
        pageComponentIds: [s.componentId],
        pageComponents: ["API"],
        date: "2026-01-01T10:00:00.000Z",
      });
      expect(deps.updates.get(s.windowSubject)).toMatchObject({
        id: s.windowId,
        status: "maintenance",
        message: "upgrading",
        startsAt: s.from.toISOString(),
        endsAt: s.to.toISOString(),
      });

      expect(deps.subscribers.get(s.subs.email)).toMatchObject({
        pageId: s.pageId,
        pageName: "Acme Status",
        pageSlug: expect.stringContaining(TEST_PREFIX),
        customDomain: "status.acme.test",
        channelType: "email",
        email: "reader@example.com",
        token: "tok-1",
        pageName: "Acme Status",
        customDomain: "status.acme.test",
      });
      expect(deps.subscribers.get(s.subs.webhook)).toMatchObject({
        channelType: "webhook",
        webhookUrl: "https://hooks.example.com/x",
        channelConfig: expect.stringContaining("headers"),
      });
      expect(deps.subscribers.get(s.subs.slack)).toMatchObject({
        channelType: "slack",
        slackChannelId: "C1",
      });

      expect(resolvePageUpdateDelivery(deps, rows[0])).toMatchObject({
        status: "ready",
        subscription: { id: s.subs.email },
        pageUpdate: { updateId: s.reportUpdateId },
      });
      expect(resolvePageUpdateDelivery(deps, rows[3])).toEqual({
        status: "skip",
        reason: "unsubscribed",
      });
    });
  });

  test("passes the sender domain only once it is verified", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const rows = [
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.reportSubject,
          payload: {
            type: "status_report_update" as const,
            updateId: s.reportUpdateId,
            subscriberId: s.subs.email,
          },
        },
      ];
      const senderDomainFor = async (
        senderDomainStatus: "pending" | "verified",
      ) => {
        await tx
          .update(page)
          .set({ senderDomain: "acme.test", senderDomainStatus })
          .where(eq(page.id, s.pageId));
        const deps = await loadPageUpdateDeliveries({ rows, db: tx });
        return deps.subscribers.get(s.subs.email)?.senderDomain;
      };

      expect(await senderDomainFor("pending")).toBeNull();
      expect(await senderDomainFor("verified")).toBe("acme.test");
    });
  });

  test("a deleted subscriber or update resolves to a skip", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const rows = [
        {
          createdAt: ROW_CREATED_AT,
          subjectKey: s.reportSubject,
          payload: {
            type: "status_report_update" as const,
            updateId: s.reportUpdateId,
            subscriberId: s.subs.email,
          },
        },
      ];
      await tx
        .delete(pageSubscriber)
        .where(eq(pageSubscriber.id, s.subs.email));
      let deps = await loadPageUpdateDeliveries({ rows, db: tx });
      expect(resolvePageUpdateDelivery(deps, rows[0])).toEqual({
        status: "skip",
        reason: "subscriber_gone",
      });

      await tx
        .delete(statusReportUpdate)
        .where(eq(statusReportUpdate.id, s.reportUpdateId));
      deps = await loadPageUpdateDeliveries({ rows, db: tx });
      expect(deps.updates.size).toBe(0);
      expect(resolvePageUpdateDelivery(deps, rows[0])).toEqual({
        status: "skip",
        reason: "update_gone",
      });
    });
  });

  test("a row of an earlier update with the same id is skipped, not sent the current one", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const stale = {
        createdAt: ROW_CREATED_AT,
        subjectKey: pageUpdateSubjectKey(
          "status_report_update",
          s.reportUpdateId,
          new Date(0),
        ),
        payload: {
          type: "status_report_update" as const,
          updateId: s.reportUpdateId,
          subscriberId: s.subs.email,
        },
      };
      const deps = await loadPageUpdateDeliveries({ rows: [stale], db: tx });
      // the current update is read, under its own key
      expect([...deps.updates.keys()]).toEqual([s.reportSubject]);
      expect(resolvePageUpdateDelivery(deps, stale)).toEqual({
        status: "skip",
        reason: "update_gone",
      });
    });
  });

  test("a subscriber created after the row, on a reused id, is skipped", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const row = {
        // written an hour before the subscriber now holding the id signed up
        createdAt: Math.floor(Date.now() / 1000) - 60 * 60,
        subjectKey: s.reportSubject,
        payload: {
          type: "status_report_update" as const,
          updateId: s.reportUpdateId,
          subscriberId: s.subs.email,
        },
      };
      const deps = await loadPageUpdateDeliveries({ rows: [row], db: tx });
      expect(resolvePageUpdateDelivery(deps, row)).toEqual({
        status: "skip",
        reason: "subscriber_gone",
      });
      expect(
        resolvePageUpdateDelivery(deps, { ...row, createdAt: ROW_CREATED_AT }),
      ).toMatchObject({ status: "ready" });
    });
  });

  test("a subscriber that now belongs to another page is skipped", async () => {
    await withTestTransaction(async (tx) => {
      const s = await seed(tx);
      const otherPage = await tx
        .insert(page)
        .values({
          workspaceId: otherWorkspaceId,
          title: "Elsewhere",
          description: "test page",
          slug: `${TEST_PREFIX}-${Math.random().toString(36).slice(2)}`,
          customDomain: "",
        })
        .returning()
        .get();
      await tx
        .update(pageSubscriber)
        .set({ pageId: otherPage.id })
        .where(eq(pageSubscriber.id, s.subs.email));
      const row = {
        createdAt: ROW_CREATED_AT,
        subjectKey: s.reportSubject,
        payload: {
          type: "status_report_update" as const,
          updateId: s.reportUpdateId,
          subscriberId: s.subs.email,
        },
      };
      const deps = await loadPageUpdateDeliveries({ rows: [row], db: tx });
      expect(resolvePageUpdateDelivery(deps, row)).toEqual({
        status: "skip",
        reason: "page_changed",
      });
    });
  });

  test("an empty claim reads nothing", async () => {
    const deps = await loadPageUpdateDeliveries({ rows: [] });
    expect(deps.updates.size + deps.subscribers.size).toBe(0);
  });
});
