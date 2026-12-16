import { asc, eq } from "@openstatus/db";
import { event } from "@openstatus/db/src/schema";
import {
  createMonitor as createMonitorRow,
  createPage as createPageRow,
  createPageComponent as createPageComponentRow,
} from "@openstatus/db/src/test/factories";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeSystemCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import {
  bulkUpdateMonitors,
  cloneMonitor,
  createMonitor,
  deleteMonitor,
  deleteMonitors,
  updateMonitorConfig,
  updateMonitorTags,
} from "../../monitor";
import {
  createNotification,
  deleteNotification,
  updateNotification,
} from "../../notification";
import {
  createPage,
  deletePage,
  newPage,
  updatePageGeneral,
  updatePageSenderDomain,
  updatePageSenderDomainStatus,
} from "../../page";
import {
  createPageComponent,
  deletePageComponent,
  updatePageComponent,
  updatePageComponentOrder,
} from "../../page-component";
import {
  createPrivateLocation,
  deletePrivateLocation,
  setPrivateLocationStatus,
  updatePrivateLocation,
} from "../../private-location";

// The monitor, status page, page component, notification and private
// location families: one event per audited change, cascades included.

let ctx: ServiceContext;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
});

async function readEvents(tx: DB) {
  const rows = await tx
    .select()
    .from(event)
    .where(eq(event.workspaceId, ctx.workspace.id))
    .orderBy(asc(event.id))
    .all();
  return rows.map(({ type, data }) => ({ type, data }));
}

function withDb(tx: DB): ServiceContext {
  return { ...ctx, db: tx };
}

let slugCount = 0;
const uniqueSlug = () => `wh-events-${Date.now()}-${slugCount++}`;

async function newMonitor(tx: DB, name = "API") {
  return createMonitor({
    ctx: withDb(tx),
    input: {
      name,
      jobType: "http",
      url: "https://example.com",
      method: "GET",
      headers: [],
      assertions: [],
      active: false,
    },
  });
}

describe("monitors", () => {
  test("created (and cloned), updated, deleted", async () => {
    await withTestTransaction(async (tx) => {
      const created = await newMonitor(tx);
      const clone = await cloneMonitor({
        ctx: withDb(tx),
        input: { id: created.id },
      });
      await updateMonitorConfig({
        ctx: withDb(tx),
        input: { id: created.id, name: "API v2" },
      });
      await deleteMonitor({ ctx: withDb(tx), input: { id: clone.id } });

      const monitor = String(created.id);
      expect(await readEvents(tx)).toEqual([
        { type: "monitor.created", data: { monitor } },
        { type: "monitor.created", data: { monitor: String(clone.id) } },
        { type: "monitor.updated", data: { monitor } },
        { type: "monitor.deleted", data: { monitor: String(clone.id) } },
      ]);
    });
  });

  test("a tag change is an update of the monitor, as its audit row says", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitorRow(ctx.workspace.id, {}, tx);
      await updateMonitorTags({
        ctx: withDb(tx),
        input: { id: row.id, tags: [] },
      });
      expect(await readEvents(tx)).toEqual([
        { type: "monitor.updated", data: { monitor: String(row.id) } },
      ]);
    });
  });

  test("bulk update and bulk delete record one event per monitor", async () => {
    await withTestTransaction(async (tx) => {
      const a = await createMonitorRow(ctx.workspace.id, {}, tx);
      const b = await createMonitorRow(ctx.workspace.id, {}, tx);
      await bulkUpdateMonitors({
        ctx: withDb(tx),
        input: { ids: [a.id, b.id], public: true },
      });
      await deleteMonitors({ ctx: withDb(tx), input: { ids: [a.id, b.id] } });
      expect(await readEvents(tx)).toEqual([
        { type: "monitor.updated", data: { monitor: String(a.id) } },
        { type: "monitor.updated", data: { monitor: String(b.id) } },
        { type: "monitor.deleted", data: { monitor: String(a.id) } },
        { type: "monitor.deleted", data: { monitor: String(b.id) } },
      ]);
    });
  });

  test("deleting a monitor records a deleted per page component that went with it", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitorRow(ctx.workspace.id, {}, tx);
      const pageA = await createPageRow(ctx.workspace.id, {}, tx);
      const pageB = await createPageRow(ctx.workspace.id, {}, tx);
      const onA = await createPageComponentRow(
        ctx.workspace.id,
        pageA.id,
        { type: "monitor", monitorId: row.id },
        tx,
      );
      const onB = await createPageComponentRow(
        ctx.workspace.id,
        pageB.id,
        { type: "monitor", monitorId: row.id },
        tx,
      );
      await deleteMonitor({ ctx: withDb(tx), input: { id: row.id } });
      expect(await readEvents(tx)).toEqual([
        { type: "monitor.deleted", data: { monitor: String(row.id) } },
        {
          type: "page_component.deleted",
          data: { page_component: String(onA.id) },
        },
        {
          type: "page_component.deleted",
          data: { page_component: String(onB.id) },
        },
      ]);
    });
  });

  test("a system pause records updated like a user pause", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitorRow(
        ctx.workspace.id,
        { active: true },
        tx,
      );
      await bulkUpdateMonitors({
        ctx: {
          ...makeSystemCtx(ctx.workspace, { job: "monitor-auto-pause" }),
          db: tx,
        },
        input: { ids: [row.id], active: false },
      });
      expect(await readEvents(tx)).toEqual([
        { type: "monitor.updated", data: { monitor: String(row.id) } },
      ]);
    });
  });
});

describe("status pages", () => {
  test("created, updated, deleted", async () => {
    await withTestTransaction(async (tx) => {
      const created = await newPage({
        ctx: withDb(tx),
        input: { title: "Status", slug: uniqueSlug() },
      });
      await updatePageGeneral({
        ctx: withDb(tx),
        input: { id: created.id, title: "Status v2", slug: uniqueSlug() },
      });
      await deletePage({ ctx: withDb(tx), input: { id: created.id } });

      const data = { status_page: String(created.id) };
      expect(await readEvents(tx)).toEqual([
        { type: "status_page.created", data },
        { type: "status_page.updated", data },
        { type: "status_page.deleted", data },
      ]);
    });
  });

  test("a sender domain change is an update, its verification is not", async () => {
    await withTestTransaction(async (tx) => {
      const created = await newPage({
        ctx: withDb(tx),
        input: { title: "Status", slug: uniqueSlug() },
      });
      await updatePageSenderDomain({
        ctx: withDb(tx),
        input: {
          id: created.id,
          senderDomain: "acme.test",
          resendId: "re_1",
          status: "pending",
        },
      });
      await updatePageSenderDomainStatus({
        ctx: withDb(tx),
        input: { id: created.id, resendId: "re_1", status: "verified" },
      });

      const data = { status_page: String(created.id) };
      expect(await readEvents(tx)).toEqual([
        { type: "status_page.created", data },
        { type: "status_page.updated", data },
      ]);
    });
  });

  test("creating a page with monitors records a created per component", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitorRow(
        ctx.workspace.id,
        { active: true },
        tx,
      );
      const created = await createPage({
        ctx: withDb(tx),
        input: {
          workspaceId: ctx.workspace.id,
          title: "With monitors",
          description: "",
          slug: uniqueSlug(),
          monitors: [{ monitorId: row.id }],
        },
      });
      const events = await readEvents(tx);
      expect(events).toHaveLength(2);
      expect(events[0]).toEqual({
        type: "status_page.created",
        data: { status_page: String(created.id) },
      });
      expect(events[1]?.type).toBe("page_component.created");
    });
  });

  test("deleting a page records a deleted per component", async () => {
    await withTestTransaction(async (tx) => {
      const page = await createPageRow(ctx.workspace.id, {}, tx);
      const component = await createPageComponentRow(
        ctx.workspace.id,
        page.id,
        {},
        tx,
      );
      await deletePage({ ctx: withDb(tx), input: { id: page.id } });
      expect(await readEvents(tx)).toEqual([
        { type: "status_page.deleted", data: { status_page: String(page.id) } },
        {
          type: "page_component.deleted",
          data: { page_component: String(component.id) },
        },
      ]);
    });
  });
});

describe("page components", () => {
  test("created, updated, deleted; data names the component only", async () => {
    await withTestTransaction(async (tx) => {
      const page = await createPageRow(ctx.workspace.id, {}, tx);
      const created = await createPageComponent({
        ctx: withDb(tx),
        input: { pageId: page.id, type: "static", name: "Website" },
      });
      await updatePageComponent({
        ctx: withDb(tx),
        input: { id: created.id, name: "Web" },
      });
      await deletePageComponent({ ctx: withDb(tx), input: { id: created.id } });

      const data = { page_component: String(created.id) };
      expect(await readEvents(tx)).toEqual([
        { type: "page_component.created", data },
        { type: "page_component.updated", data },
        { type: "page_component.deleted", data },
      ]);
    });
  });

  test("a layout save records each component's change", async () => {
    await withTestTransaction(async (tx) => {
      const page = await createPageRow(ctx.workspace.id, {}, tx);
      const kept = await createPageComponentRow(
        ctx.workspace.id,
        page.id,
        { name: "Kept" },
        tx,
      );
      const removed = await createPageComponentRow(
        ctx.workspace.id,
        page.id,
        { name: "Removed" },
        tx,
      );
      await updatePageComponentOrder({
        ctx: withDb(tx),
        input: {
          pageId: page.id,
          components: [
            { id: kept.id, order: 0, name: "Kept", type: "static" },
            { order: 1, name: "Added", type: "static" },
          ],
          groups: [],
        },
      });
      const events = await readEvents(tx);
      expect(events.slice(0, 2)).toEqual([
        {
          type: "page_component.deleted",
          data: { page_component: String(removed.id) },
        },
        {
          type: "page_component.updated",
          data: { page_component: String(kept.id) },
        },
      ]);
      expect(events.slice(2).map((e) => e.type)).toEqual([
        "page_component.created",
      ]);
    });
  });
});

describe("notifications", () => {
  test("created, updated, deleted", async () => {
    await withTestTransaction(async (tx) => {
      const discord = { discord: "https://discord.com/api/webhooks/1/abc" };
      const created = await createNotification({
        ctx: withDb(tx),
        input: { name: "Discord", provider: "discord", data: discord },
      });
      await updateNotification({
        ctx: withDb(tx),
        input: { id: created.id, name: "Discord #ops", data: discord },
      });
      await deleteNotification({ ctx: withDb(tx), input: { id: created.id } });

      const data = { notification: String(created.id) };
      expect(await readEvents(tx)).toEqual([
        { type: "notification.created", data },
        { type: "notification.updated", data },
        { type: "notification.deleted", data },
      ]);
    });
  });
});

describe("private locations", () => {
  test("created, updated, deleted", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createPrivateLocation({
        ctx: withDb(tx),
        input: { name: "Basement", monitors: [] },
      });
      await updatePrivateLocation({
        ctx: withDb(tx),
        input: { id: created.id, name: "Attic" },
      });
      await deletePrivateLocation({
        ctx: withDb(tx),
        input: { id: created.id },
      });

      const data = { private_location: String(created.id) };
      expect(await readEvents(tx)).toEqual([
        { type: "private_location.created", data },
        { type: "private_location.updated", data },
        { type: "private_location.deleted", data },
      ]);
    });
  });

  test("the health cron's status flip records nothing", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createPrivateLocation({
        ctx: withDb(tx),
        input: { name: "Basement", monitors: [] },
      });
      const before = await readEvents(tx);
      await setPrivateLocationStatus({
        ctx: {
          ...makeSystemCtx(ctx.workspace, { job: "private-location-health" }),
          db: tx,
        },
        input: { id: created.id, status: "active" },
      });
      expect(await readEvents(tx)).toEqual(before);
    });
  });
});
