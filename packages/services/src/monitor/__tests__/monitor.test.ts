import { and, db, eq, inArray, isNull } from "@openstatus/db";
import {
  monitor,
  monitorIncidentTable,
  monitorRun,
  monitorStatusTable,
  monitorTag,
  monitorTagsToMonitors,
  notification,
  notificationsToMonitors,
  page,
  pageComponent,
  pageSubscriber,
  pageSubscriberToPageComponent,
  selectWorkspaceSchema,
  workspace,
} from "@openstatus/db/src/schema";
import { outbox } from "@openstatus/db/src/schema";
import { createWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  clearAuditLog,
  expectAuditRow,
  makeApiKeyCtx,
  makeSystemCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { DrizzleTx, ServiceContext } from "../../context";
import {
  ForbiddenError,
  LimitExceededError,
  NotFoundError,
} from "../../errors";
import { getMonitorIncident } from "../../monitor-incident/list";
import {
  monitorNotification,
  monitorSubjectKey,
} from "../../notification/kinds";
import { cloneMonitor } from "../clone";
import { createMonitor } from "../create";
import { deleteMonitor, deleteMonitors } from "../delete";
import { pickDefaultRegions } from "../internal";
import { getMonitor, listMonitors } from "../list";
import {
  updateMonitorNotifiers,
  updateMonitorSchedulingRegions,
  updateMonitorTags,
} from "../relations";
import { triggerMonitorRun } from "../trigger";
import {
  bulkUpdateMonitors,
  updateMonitorConfig,
  updateMonitorGeneral,
} from "../update";

const TEST_PREFIX = "svc-monitor-test";

let teamCtx: ServiceContext;
let freeCtx: ServiceContext;
let teamWorkspaceId: number;
let freeWorkspaceId: number;
let testTagId: number;
let testNotificationId: number;

beforeAll(async () => {
  // Own workspaces per suite — relying on the shared seeded workspace races
  // sibling suites that wipe its tags/notifications (e.g. monitor-tag).
  const team = selectWorkspaceSchema.parse(await createWorkspace());
  const free = selectWorkspaceSchema.parse(await createWorkspace());
  teamWorkspaceId = team.id;
  freeWorkspaceId = free.id;
  teamCtx = makeUserCtx(team, { userId: 1 });
  freeCtx = makeUserCtx(free, { userId: 2 });

  const tagRow = await db
    .insert(monitorTag)
    .values({
      workspaceId: team.id,
      name: `${TEST_PREFIX}-tag`,
      color: "#000000",
    })
    .returning()
    .get();
  testTagId = tagRow.id;

  const notifRow = await db
    .insert(notification)
    .values({
      workspaceId: team.id,
      name: `${TEST_PREFIX}-notif`,
      provider: "email",
      data: JSON.stringify({ email: "test@example.com" }),
    })
    .returning()
    .get();
  testNotificationId = notifRow.id;
});

afterAll(async () => {
  await db
    .delete(monitorTag)
    .where(eq(monitorTag.id, testTagId))
    .catch(() => undefined);
  await db
    .delete(notification)
    .where(eq(notification.id, testNotificationId))
    .catch(() => undefined);
  await db
    .delete(workspace)
    .where(inArray(workspace.id, [teamWorkspaceId, freeWorkspaceId]))
    .catch(() => undefined);
});

describe("createMonitor", () => {
  test("http happy path — stores defaults + emits audit", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-http`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      expect(row.jobType).toBe("http");
      expect(row.url).toBe("https://example.com");
      expect(row.regions.length).toBeGreaterThan(0);

      await expectAuditRow({
        workspaceId: teamCtx.workspace.id,
        action: "monitor.create",
        entityType: "monitor",
        entityId: row.id,
        db: tx,
      });
    });
  });

  test("tcp happy path", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-tcp`,
          jobType: "tcp",
          url: "example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      expect(row.jobType).toBe("tcp");
    });
  });

  test("dns happy path", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-dns`,
          jobType: "dns",
          url: "example.com",
          method: "GET",
          headers: [],
          assertions: [
            {
              version: "v1",
              type: "dnsRecord",
              key: "A",
              compare: "eq",
              target: "1.1.1.1",
            },
          ],
          active: false,
        },
      });
      expect(row.jobType).toBe("dns");
    });
  });

  test("rejects read-only actor", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        createMonitor({
          ctx,
          input: {
            name: `${TEST_PREFIX}-read-only`,
            jobType: "http",
            url: "https://example.com",
            method: "GET",
            headers: [],
            assertions: [],
            active: false,
          },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("deleteMonitor", () => {
  test("soft-deletes + removes tag / notifier associations", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-delete`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      // Attach relations.
      await tx
        .insert(monitorTagsToMonitors)
        .values({ monitorId: row.id, monitorTagId: testTagId });
      await tx.insert(notificationsToMonitors).values({
        monitorId: row.id,
        notificationId: testNotificationId,
      });

      await deleteMonitor({ ctx, input: { id: row.id } });

      const after = await tx
        .select()
        .from(monitor)
        .where(eq(monitor.id, row.id))
        .get();
      expect(after?.deletedAt).toBeInstanceOf(Date);
      expect(after?.active).toBe(false);

      const tagAssoc = await tx
        .select()
        .from(monitorTagsToMonitors)
        .where(eq(monitorTagsToMonitors.monitorId, row.id))
        .all();
      const notifAssoc = await tx
        .select()
        .from(notificationsToMonitors)
        .where(eq(notificationsToMonitors.monitorId, row.id))
        .all();
      expect(tagAssoc).toHaveLength(0);
      expect(notifAssoc).toHaveLength(0);
    });
  });

  test("cancels the monitor's pending alerts on the outbox", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-delete-outbox`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const subjectKey = monitorSubjectKey(row.id);
      const now = Math.floor(Date.now() / 1000);
      await tx.insert(outbox).values({
        kind: monitorNotification.kind,
        dedupKey: `${TEST_PREFIX}:${row.id}:${now}`,
        subjectKey,
        workspaceId: ctx.workspace.id,
        payload: {},
        nextAttemptAt: now,
        deadlineAt: now + 300,
        createdAt: now,
      });

      await deleteMonitor({ ctx, input: { id: row.id } });

      const rows = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.subjectKey, subjectKey))
        .all();
      expect(rows).toMatchObject([
        { deliveryStatus: "settled", outcome: "canceled" },
      ]);
    });
  });

  test("throws NotFoundError for cross-workspace delete", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-cross-ws-delete`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await expect(
        deleteMonitor({ ctx: { ...freeCtx, db: tx }, input: { id: row.id } }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  test("second delete returns NotFoundError (idempotency guard)", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      // Regression for the Cubic P2 fix: `getMonitorInWorkspace` filters
      // by `isNull(deletedAt)`, so a second `deleteMonitor` on the same
      // id should throw `NotFoundError` rather than silently re-running
      // the soft-delete / cascade / audit sequence on a tombstoned row.
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-double-delete`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await deleteMonitor({ ctx, input: { id: row.id } });
      await expect(
        deleteMonitor({ ctx, input: { id: row.id } }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  test("unsubscribes subscribers scoped only to deleted monitor's component", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const monA = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-sub-del-a`,
          jobType: "http",
          url: "https://a.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const monB = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-sub-del-b`,
          jobType: "http",
          url: "https://b.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const pageRow = await tx
        .insert(page)
        .values({
          workspaceId: teamWorkspaceId,
          title: `${TEST_PREFIX}-sub-page`,
          description: "test",
          slug: `${TEST_PREFIX}-sub-slug`,
          customDomain: "",
        })
        .returning()
        .get();
      const compA = await tx
        .insert(pageComponent)
        .values({
          workspaceId: teamWorkspaceId,
          pageId: pageRow.id,
          type: "monitor",
          monitorId: monA.id,
          name: "A",
        })
        .returning()
        .get();
      const compB = await tx
        .insert(pageComponent)
        .values({
          workspaceId: teamWorkspaceId,
          pageId: pageRow.id,
          type: "monitor",
          monitorId: monB.id,
          name: "B",
        })
        .returning()
        .get();

      const onlyASub = await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          email: "mon-only-a@example.com",
          channelType: "email",
          token: "mon-tok-a",
          acceptedAt: new Date(),
        })
        .returning()
        .get();
      await tx.insert(pageSubscriberToPageComponent).values({
        pageSubscriberId: onlyASub.id,
        pageComponentId: compA.id,
      });

      const bothSub = await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          email: "mon-both@example.com",
          channelType: "email",
          token: "mon-tok-both",
          acceptedAt: new Date(),
        })
        .returning()
        .get();
      await tx.insert(pageSubscriberToPageComponent).values([
        { pageSubscriberId: bothSub.id, pageComponentId: compA.id },
        { pageSubscriberId: bothSub.id, pageComponentId: compB.id },
      ]);

      const pageSub = await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          email: "mon-page@example.com",
          channelType: "email",
          token: "mon-tok-page",
          acceptedAt: new Date(),
        })
        .returning()
        .get();

      await deleteMonitor({ ctx, input: { id: monA.id } });

      const subs = await tx
        .select()
        .from(pageSubscriber)
        .where(eq(pageSubscriber.pageId, pageRow.id))
        .all();
      const byId = new Map(subs.map((s) => [s.id, s]));
      expect(byId.get(onlyASub.id)?.unsubscribedAt).toBeInstanceOf(Date);
      expect(byId.get(bothSub.id)?.unsubscribedAt).toBeNull();
      expect(byId.get(pageSub.id)?.unsubscribedAt).toBeNull();
    });
  });
});

describe("deleteMonitors (bulk)", () => {
  test("soft-deletes all ids and strips associations", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const a = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-a`,
          jobType: "http",
          url: "https://a.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const b = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-b`,
          jobType: "http",
          url: "https://b.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      await deleteMonitors({
        ctx,
        input: { ids: [a.id, b.id] },
      });

      const rows = await tx
        .select({ id: monitor.id, deletedAt: monitor.deletedAt })
        .from(monitor)
        .where(inArray(monitor.id, [a.id, b.id]))
        .all();
      expect(rows).toHaveLength(2);
      for (const r of rows) expect(r.deletedAt).toBeInstanceOf(Date);
    });
  });

  test("unsubscribes subscribers scoped only to deleted monitors' components", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const monA = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-sub-a`,
          jobType: "http",
          url: "https://a.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const monB = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-sub-b`,
          jobType: "http",
          url: "https://b.example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      const pageRow = await tx
        .insert(page)
        .values({
          workspaceId: teamWorkspaceId,
          title: `${TEST_PREFIX}-bulk-sub-page`,
          description: "test",
          slug: `${TEST_PREFIX}-bulk-sub-slug`,
          customDomain: "",
        })
        .returning()
        .get();
      const compA = await tx
        .insert(pageComponent)
        .values({
          workspaceId: teamWorkspaceId,
          pageId: pageRow.id,
          type: "monitor",
          monitorId: monA.id,
          name: "Bulk A",
        })
        .returning()
        .get();
      const compB = await tx
        .insert(pageComponent)
        .values({
          workspaceId: teamWorkspaceId,
          pageId: pageRow.id,
          type: "monitor",
          monitorId: monB.id,
          name: "Bulk B",
        })
        .returning()
        .get();

      const bothSub = await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          email: "bulk-both@example.com",
          channelType: "email",
          token: "bulk-tok-both",
          acceptedAt: new Date(),
        })
        .returning()
        .get();
      await tx.insert(pageSubscriberToPageComponent).values([
        { pageSubscriberId: bothSub.id, pageComponentId: compA.id },
        { pageSubscriberId: bothSub.id, pageComponentId: compB.id },
      ]);

      const pageSub = await tx
        .insert(pageSubscriber)
        .values({
          pageId: pageRow.id,
          email: "bulk-page@example.com",
          channelType: "email",
          token: "bulk-tok-page",
          acceptedAt: new Date(),
        })
        .returning()
        .get();

      await deleteMonitors({ ctx, input: { ids: [monA.id, monB.id] } });

      const subs = await tx
        .select()
        .from(pageSubscriber)
        .where(eq(pageSubscriber.pageId, pageRow.id))
        .all();
      const byId = new Map(subs.map((s) => [s.id, s]));
      expect(byId.get(bothSub.id)?.unsubscribedAt).toBeInstanceOf(Date);
      expect(byId.get(pageSub.id)?.unsubscribedAt).toBeNull();
    });
  });
});

describe("cloneMonitor", () => {
  test("duplicates the row with a `(Copy)` name", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const source = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-source`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      const clone = await cloneMonitor({
        ctx,
        input: { id: source.id },
      });

      expect(clone.id).not.toBe(source.id);
      expect(clone.name).toBe(`${source.name} (Copy)`);
      expect(clone.url).toBe(source.url);
    });
  });

  test("resets status to active even when source is degraded/error", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      // Regression for the Cubic P2 fix: `clone.ts` destructures
      // `status` out of the source row before spreading, so a clone
      // always starts in `"active"` state rather than inheriting the
      // source's stale health. Flipping the source's status via a
      // direct db update — `createMonitor` doesn't accept `status`
      // input, and `"active"` is the insert default.
      const source = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-clone-status-reset`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await tx
        .update(monitor)
        .set({ status: "error" })
        .where(eq(monitor.id, source.id));

      const clone = await cloneMonitor({
        ctx,
        input: { id: source.id },
      });

      expect(clone.status).toBe("active");
    });
  });

  test("rejects a source whose periodicity is outside the current plan", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const source = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-clone-periodicity`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      // Simulates a monitor that predates a downgrade.
      await tx
        .update(monitor)
        .set({ periodicity: "30s" })
        .where(eq(monitor.id, source.id));

      const downgradedCtx: ServiceContext = {
        ...ctx,
        workspace: {
          ...ctx.workspace,
          limits: { ...ctx.workspace.limits, periodicity: ["10m", "30m"] },
        },
      };

      await expect(
        cloneMonitor({ ctx: downgradedCtx, input: { id: source.id } }),
      ).rejects.toBeInstanceOf(LimitExceededError);
    });
  });

  test("rejects a source whose regions are outside the current plan", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const source = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-clone-regions`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await tx
        .update(monitor)
        .set({ regions: "ams,iad,gru" })
        .where(eq(monitor.id, source.id));

      const downgradedCtx: ServiceContext = {
        ...ctx,
        workspace: {
          ...ctx.workspace,
          limits: { ...ctx.workspace.limits, "max-regions": 2 },
        },
      };

      await expect(
        cloneMonitor({ ctx: downgradedCtx, input: { id: source.id } }),
      ).rejects.toBeInstanceOf(LimitExceededError);
    });
  });
});

describe("updateMonitorTags / updateMonitorNotifiers", () => {
  test("replaces the full tag set with deduped ids", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-tags`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      await updateMonitorTags({
        ctx,
        input: { id: row.id, tags: [testTagId, testTagId] },
      });
      const assoc = await tx
        .select()
        .from(monitorTagsToMonitors)
        .where(eq(monitorTagsToMonitors.monitorId, row.id))
        .all();
      expect(assoc).toHaveLength(1);
    });
  });

  test("throws ForbiddenError when tag is in another workspace", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-tag-forbidden`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await expect(
        updateMonitorTags({
          ctx: { ...freeCtx, db: tx },
          input: { id: row.id, tags: [testTagId] },
        }),
      ).rejects.toBeInstanceOf(NotFoundError); // monitor is in another ws
    });
  });

  test("replaces the full notifier set", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-notif`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await updateMonitorNotifiers({
        ctx,
        input: { id: row.id, notifiers: [testNotificationId] },
      });
      const assoc = await tx
        .select()
        .from(notificationsToMonitors)
        .where(eq(notificationsToMonitors.monitorId, row.id))
        .all();
      expect(assoc).toHaveLength(1);
    });
  });

  test("throws ForbiddenError when notifier is in another workspace", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...freeCtx, db: tx };
      // free ctx owns its own monitor; pass team's notificationId (which is in
      // team's workspace) into the update under free ctx → the monitor lookup
      // would fail first (NotFoundError), so we build an in-free monitor and
      // try to attach team's notifier.
      const freeMonitor = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-free-notif`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      await expect(
        updateMonitorNotifiers({
          ctx,
          input: { id: freeMonitor.id, notifiers: [testNotificationId] },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("list / get", () => {
  test("respects workspace isolation + soft-delete", async () => {
    await withTestTransaction(async (tx) => {
      const teamCtxTx = { ...teamCtx, db: tx };
      const freeCtxTx = { ...freeCtx, db: tx };
      const row = await createMonitor({
        ctx: teamCtxTx,
        input: {
          name: `${TEST_PREFIX}-list`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      await expect(
        getMonitor({ ctx: freeCtxTx, input: { id: row.id } }),
      ).rejects.toBeInstanceOf(NotFoundError);

      const { items } = await listMonitors({
        ctx: freeCtxTx,
        input: { limit: 100, offset: 0, order: "desc" },
      });
      expect(items.find((m) => m.id === row.id)).toBeUndefined();

      // Soft-delete, then verify it disappears from the team list too.
      await deleteMonitor({ ctx: teamCtxTx, input: { id: row.id } });
      const { items: teamItems } = await listMonitors({
        ctx: teamCtxTx,
        input: { limit: 1000, offset: 0, order: "desc" },
      });
      expect(teamItems.find((m) => m.id === row.id)).toBeUndefined();
    });
  });

  test("returns each monitor's open and latest outages, newest first", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const createHttpMonitor = (name: string) =>
        createMonitor({
          ctx,
          input: {
            name: `${TEST_PREFIX}-${name}`,
            jobType: "http",
            url: "https://example.com",
            method: "GET",
            headers: [],
            assertions: [],
            active: true,
          },
        });
      const busy = await createHttpMonitor("outages-busy");
      const quiet = await createHttpMonitor("outages-quiet");
      const jan = new Date("2026-01-01T00:00:00Z");
      const feb = new Date("2026-02-01T00:00:00Z");
      const mar = new Date("2026-03-01T00:00:00Z");
      const workspaceId = teamWorkspaceId;
      await tx.insert(monitorIncidentTable).values([
        { workspaceId, monitorId: busy.id, startedAt: jan, resolvedAt: jan },
        { workspaceId, monitorId: busy.id, startedAt: feb },
        { workspaceId, monitorId: busy.id, startedAt: mar, resolvedAt: mar },
        { workspaceId, monitorId: quiet.id, startedAt: jan, resolvedAt: jan },
      ]);

      const { items } = await listMonitors({
        ctx,
        input: { limit: 1000, offset: 0, order: "desc" },
      });
      const startedAt = (id: number) =>
        items.find((m) => m.id === id)?.incidents.map((i) => i.startedAt);
      expect(startedAt(busy.id)).toEqual([mar, feb]);
      expect(startedAt(quiet.id)).toEqual([jan]);
    });
  });
});

// `totalSize` is derived from the page length whenever that is unambiguous,
// and only falls back to `count(*)` when it isn't. The derivation must agree
// with the count in every case, including past the end of the result set.
describe("listMonitors totalSize", () => {
  /** Seed `n` monitors and return the workspace's true monitor count. */
  const seed = async (tx: DrizzleTx, ctx: ServiceContext, n: number) => {
    for (let i = 0; i < n; i++) {
      await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-total-${i}`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });
    }
    const rows = await tx
      .select({ id: monitor.id })
      .from(monitor)
      .where(
        and(
          eq(monitor.workspaceId, ctx.workspace.id),
          isNull(monitor.deletedAt),
        ),
      )
      .all();
    return rows.length;
  };

  test("a short page derives the total from offset + rows", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const total = await seed(tx, ctx, 3);

      const { items, totalSize } = await listMonitors({
        ctx,
        input: { limit: total + 10, offset: 0, order: "desc" },
      });
      expect(items).toHaveLength(total);
      expect(totalSize).toBe(total);
    });
  });

  test("a full page falls back to count(*)", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const total = await seed(tx, ctx, 3);

      const { items, totalSize } = await listMonitors({
        ctx,
        input: { limit: 1, offset: 0, order: "desc" },
      });
      expect(items).toHaveLength(1);
      // Derivation alone would say 1; only the count knows the real total.
      expect(totalSize).toBe(total);
    });
  });

  test("a mid-list page reports the full total, not the page end", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const total = await seed(tx, ctx, 3);

      const { totalSize } = await listMonitors({
        ctx,
        input: { limit: 2, offset: 1, order: "desc" },
      });
      expect(totalSize).toBe(total);
    });
  });

  test("an offset past the end still reports the true total", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const total = await seed(tx, ctx, 3);

      const { items, totalSize } = await listMonitors({
        ctx,
        input: { limit: 10, offset: total + 50, order: "desc" },
      });
      expect(items).toHaveLength(0);
      // Regression: deriving `offset + rows.length` here would report the
      // offset itself as the total.
      expect(totalSize).toBe(total);
    });
  });

  test("an empty result at offset 0 reports zero", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...freeCtx, db: tx };
      const total = await seed(tx, ctx, 0);

      const { items, totalSize } = await listMonitors({
        ctx,
        input: { limit: 100, offset: 0, order: "desc" },
      });
      expect(items).toHaveLength(total);
      expect(totalSize).toBe(total);
    });
  });
});

describe("updateMonitorGeneral", () => {
  test("updates name / url / assertions and audits", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-gen`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      const updated = await updateMonitorGeneral({
        ctx,
        input: {
          id: row.id,
          name: `${TEST_PREFIX}-gen-renamed`,
          jobType: "http",
          url: "https://example.org",
          method: "POST",
          headers: [{ key: "X-Test", value: "yes" }],
          assertions: [],
          active: true,
        },
      });

      expect(updated.name).toBe(`${TEST_PREFIX}-gen-renamed`);
      expect(updated.url).toBe("https://example.org");
      expect(updated.method).toBe("POST");
      await expectAuditRow({
        workspaceId: teamCtx.workspace.id,
        action: "monitor.update",
        entityType: "monitor",
        entityId: row.id,
        db: tx,
      });
    });
  });

  test("persists the gRPC service / TLS mode", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-gen-grpc`,
          jobType: "grpc",
          url: "api.example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      expect(row.grpcService).toBe(null);
      expect(row.grpcTls).toBe("tls");

      const updated = await updateMonitorGeneral({
        ctx,
        input: {
          id: row.id,
          name: `${TEST_PREFIX}-gen-grpc`,
          jobType: "grpc",
          url: "api.example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
          grpcService: "checkout.v1.CheckoutService",
          grpcTls: "plaintext",
        },
      });

      expect(updated.grpcService).toBe("checkout.v1.CheckoutService");
      expect(updated.grpcTls).toBe("plaintext");
    });
  });

  test("omitting the gRPC fields leaves them untouched", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-gen-grpc-keep`,
          jobType: "grpc",
          url: "api.example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
          grpcService: "checkout.v1.CheckoutService",
          grpcTls: "plaintext",
        },
      });

      const updated = await updateMonitorGeneral({
        ctx,
        input: {
          id: row.id,
          name: `${TEST_PREFIX}-gen-grpc-keep-2`,
          jobType: "grpc",
          url: "api.example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      expect(updated.grpcService).toBe("checkout.v1.CheckoutService");
      expect(updated.grpcTls).toBe("plaintext");
    });
  });
});

describe("bulkUpdateMonitors", () => {
  test("system actor pauses active monitors and audits", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const a = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-a`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });
      const b = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-bulk-b`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      await bulkUpdateMonitors({
        ctx: {
          ...makeSystemCtx(teamCtx.workspace, { job: "monitor-auto-pause" }),
          db: tx,
        },
        input: { ids: [a.id, b.id], active: false },
      });

      const rows = await tx
        .select()
        .from(monitor)
        .where(inArray(monitor.id, [a.id, b.id]))
        .all();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.active).toBe(false);
      }

      for (const id of [a.id, b.id]) {
        const audits = await readAuditLog({
          workspaceId: teamCtx.workspace.id,
          entityType: "monitor",
          entityId: id,
          db: tx,
        });
        const hit = audits.find(
          (row) =>
            row.action === "monitor.update" && row.actorType === "system",
        );
        expect(hit).toBeDefined();
        expect(hit?.actorId).toBe("monitor-auto-pause");
      }
    });
  });

  test("ignores ids outside the workspace", async () => {
    await withTestTransaction(async (tx) => {
      const foreign = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-bulk-foreign`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      await bulkUpdateMonitors({
        ctx: {
          ...makeSystemCtx(freeCtx.workspace, { job: "monitor-auto-pause" }),
          db: tx,
        },
        input: { ids: [foreign.id], active: false },
      });

      const row = await tx
        .select()
        .from(monitor)
        .where(eq(monitor.id, foreign.id))
        .get();
      expect(row?.active).toBe(true);

      const audits = await readAuditLog({
        workspaceId: freeCtx.workspace.id,
        entityType: "monitor",
        entityId: foreign.id,
        db: tx,
      });
      expect(audits).toHaveLength(0);
    });
  });

  test("rejects read-only actor", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        bulkUpdateMonitors({ ctx, input: { ids: [1], active: false } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("updateMonitorConfig", () => {
  test("rejects read-only actor", async () => {
    await withTestTransaction(async (tx) => {
      const readOnlyCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        updateMonitorConfig({
          ctx: readOnlyCtx,
          input: { id: 999_999_999, name: "nope" },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("patches only supplied fields and leaves the rest intact", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-cfg`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
          periodicity: "10m",
          regions: ["ams"],
          timeout: 30_000,
          retry: 2,
          description: "keep me",
        },
      });

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: row.id, name: `${TEST_PREFIX}-cfg-renamed`, retry: 5 },
      });

      expect(updated.name).toBe(`${TEST_PREFIX}-cfg-renamed`);
      expect(updated.retry).toBe(5);
      // Untouched fields survive the patch.
      expect(updated.url).toBe("https://example.com");
      expect(updated.periodicity).toBe("10m");
      expect(updated.timeout).toBe(30_000);
      expect(updated.description).toBe("keep me");
      expect(updated.regions).toEqual(["ams"]);
    });
  });

  test("emits a single monitor.update audit row per call", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-cfg-audit`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      await updateMonitorConfig({
        ctx,
        input: {
          id: row.id,
          name: `${TEST_PREFIX}-cfg-audit-2`,
          public: true,
          timeout: 20_000,
          followRedirects: false,
        },
      });

      const rows = await readAuditLog({
        workspaceId: teamCtx.workspace.id,
        entityType: "monitor",
        entityId: String(row.id),
        db: tx,
      });
      const updates = rows.filter((r) => r.action === "monitor.update");
      expect(updates).toHaveLength(1);
    });
  });

  test("throws NotFoundError for cross-workspace id", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-cfg-cross`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      await expect(
        updateMonitorConfig({
          ctx: { ...freeCtx, db: tx },
          input: { id: row.id, name: "nope" },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe("triggerMonitorRun", () => {
  test("rejects read-only actor before touching the DB", async () => {
    await withTestTransaction(async (tx) => {
      const readOnlyCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        triggerMonitorRun({
          ctx: readOnlyCtx,
          input: { id: 999_999_999 },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("records a run and returns the monitor with region status", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-trigger`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
          regions: ["ams"],
        },
      });

      const result = await triggerMonitorRun({ ctx, input: { id: row.id } });

      expect(result.monitor.id).toBe(row.id);
      expect(result.monitor.regions).toEqual(["ams"]);
      expect(typeof result.runId).toBe("number");

      const runs = await tx
        .select()
        .from(monitorRun)
        .where(eq(monitorRun.monitorId, row.id))
        .all();
      expect(runs).toHaveLength(1);
    });
  });

  test("throws NotFoundError for cross-workspace id", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-trigger-cross`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      await expect(
        triggerMonitorRun({
          ctx: { ...freeCtx, db: tx },
          input: { id: row.id },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe("createMonitor config fields", () => {
  test("persists every field the public API can set", async () => {
    await withTestTransaction(async (tx) => {
      // These columns are only reachable through the API's create path;
      // if the service silently drops one, the monitor runs with a
      // default the caller never asked for.
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-full`,
          jobType: "http",
          url: "https://example.com",
          method: "POST",
          headers: [{ key: "X-Api", value: "1" }],
          assertions: [],
          active: true,
          periodicity: "5m",
          regions: ["ams", "iad"],
          description: "full config",
          public: true,
          timeout: 12_000,
          degradedAfter: 3_000,
          retry: 4,
          followRedirects: false,
          otelEndpoint: "https://otel.example.com",
          otelHeaders: [{ key: "authorization", value: "Bearer x" }],
        },
      });

      expect(row.description).toBe("full config");
      expect(row.public).toBe(true);
      expect(row.timeout).toBe(12_000);
      expect(row.degradedAfter).toBe(3_000);
      expect(row.retry).toBe(4);
      expect(row.followRedirects).toBe(false);
      expect(row.otelEndpoint).toBe("https://otel.example.com");
      expect(row.regions).toEqual(["ams", "iad"]);
      expect(row.periodicity).toBe("5m");
    });
  });

  test("omitted config fields fall through to the column defaults", async () => {
    await withTestTransaction(async (tx) => {
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-defaults`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      expect(row.timeout).toBe(45_000);
      expect(row.retry).toBe(3);
      expect(row.followRedirects).toBe(true);
      expect(row.public).toBe(false);
      expect(row.description).toBe("");
      expect(row.degradedAfter).toBe(null);
    });
  });

  test("an empty regions array is honoured, not replaced by plan defaults", async () => {
    await withTestTransaction(async (tx) => {
      // The API has never auto-assigned regions; `[]` must stay `[]`.
      const row = await createMonitor({
        ctx: { ...teamCtx, db: tx },
        input: {
          name: `${TEST_PREFIX}-no-regions`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
          regions: [],
        },
      });

      expect(row.regions).toEqual([]);
    });
  });
});

describe("updateMonitorConfig clearing + replacement", () => {
  async function seed(tx: DrizzleTx, name: string) {
    return createMonitor({
      ctx: { ...teamCtx, db: tx },
      input: {
        name,
        jobType: "http",
        url: "https://example.com",
        method: "GET",
        headers: [],
        assertions: [
          { version: "v1", type: "status", compare: "eq", target: 200 },
        ],
        active: false,
        degradedAfter: 5_000,
      },
    });
  }

  test("degradedAfter: null clears the column", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-clear-degraded`);
      expect(row.degradedAfter).toBe(5_000);

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: row.id, degradedAfter: null },
      });
      expect(updated.degradedAfter).toBe(null);
    });
  });

  test("degradedAfter omitted leaves the column untouched", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-keep-degraded`);

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: row.id, name: `${TEST_PREFIX}-keep-degraded-2` },
      });
      expect(updated.degradedAfter).toBe(5_000);
    });
  });

  // The proto declares 0–300_000 ms for `timeout`/`degraded_at`; the RPC API
  // accepted that range before these verbs existed, so they must too.
  test("accepts the proto's full 0–300_000 ms timeout range", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-wide-timeout`);

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: row.id, timeout: 300_000, degradedAfter: 90_000 },
      });
      expect(updated.timeout).toBe(300_000);
      expect(updated.degradedAfter).toBe(90_000);

      const created = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-wide-timeout-create`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
          timeout: 300_000,
          degradedAfter: 90_000,
        },
      });
      expect(created.timeout).toBe(300_000);
      expect(created.degradedAfter).toBe(90_000);
    });
  });

  test("rejects a timeout above the proto's ceiling", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-over-timeout`);

      await expect(
        updateMonitorConfig({ ctx, input: { id: row.id, timeout: 300_001 } }),
      ).rejects.toThrow();
    });
  });

  test("assertions replace wholesale rather than merging", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-replace-assertions`);

      const updated = await updateMonitorConfig({
        ctx,
        input: {
          id: row.id,
          assertions: [
            { version: "v1", type: "status", compare: "eq", target: 204 },
          ],
        },
      });

      const stored = JSON.parse(updated.assertions ?? "[]");
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ target: 204 });
    });
  });

  // Matches the pre-service RPC path, where an empty converter result was
  // `undefined` and Drizzle skipped the column. Omission never clears.
  test("assertions omitted leaves the stored list untouched", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-keep-assertions`);

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: row.id, name: `${TEST_PREFIX}-keep-assertions-2` },
      });

      const stored = JSON.parse(updated.assertions ?? "[]");
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ target: 200 });
    });
  });

  test("no-op update emits no audit row", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await seed(tx, `${TEST_PREFIX}-noop`);
      await clearAuditLog(teamCtx.workspace.id, { db: tx });

      await updateMonitorConfig({
        ctx,
        input: { id: row.id, name: `${TEST_PREFIX}-noop` },
      });

      const rows = await readAuditLog({
        workspaceId: teamCtx.workspace.id,
        entityType: "monitor",
        entityId: String(row.id),
        db: tx,
      });
      expect(rows.filter((r) => r.action === "monitor.update")).toHaveLength(0);
    });
  });
});

describe("triggerMonitorRun quota", () => {
  test("throws LimitExceededError once the monthly quota is spent", async () => {
    await withTestTransaction(async (tx) => {
      // Quota is the only thing standing between an API key and unbounded
      // outbound probes, so prove the ceiling actually stops the run.
      const limit = teamCtx.workspace.limits["synthetic-checks"];
      const ctx = { ...teamCtx, db: tx };
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-quota`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
          regions: ["ams"],
        },
      });

      for (let i = 0; i < limit; i++) {
        await tx.insert(monitorRun).values({
          monitorId: row.id,
          workspaceId: teamCtx.workspace.id,
          runnedAt: new Date(),
        });
      }

      await expect(
        triggerMonitorRun({ ctx, input: { id: row.id } }),
      ).rejects.toBeInstanceOf(LimitExceededError);
    });
  });
});

describe("monitor count quota", () => {
  const input = (name: string) => ({
    name,
    jobType: "http" as const,
    url: "https://example.com",
    method: "GET" as const,
    headers: [],
    assertions: [],
    active: true,
  });

  // Both suite workspaces are team-plan, so pin the cap on the row —
  // `assertWithinLimit` re-reads it, and the tx rolls the override back.
  const capAtOne = async (tx: DrizzleTx) => {
    await tx
      .update(workspace)
      .set({ limits: JSON.stringify({ monitors: 1 }) })
      .where(eq(workspace.id, freeWorkspaceId));
    return { ...freeCtx, db: tx };
  };

  test("createMonitor rejects once the plan's monitor cap is spent", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = await capAtOne(tx);
      await createMonitor({ ctx, input: input(`${TEST_PREFIX}-cap-1`) });

      await expect(
        createMonitor({ ctx, input: input(`${TEST_PREFIX}-cap-2`) }),
      ).rejects.toBeInstanceOf(LimitExceededError);
    });
  });

  test("a soft-deleted monitor frees its slot", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = await capAtOne(tx);
      const first = await createMonitor({
        ctx,
        input: input(`${TEST_PREFIX}-cap-reuse-1`),
      });
      await deleteMonitor({ ctx, input: { id: first.id } });

      await expect(
        createMonitor({ ctx, input: input(`${TEST_PREFIX}-cap-reuse-2`) }),
      ).resolves.toBeDefined();
    });
  });

  test("cloneMonitor rejects once the cap is spent", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = await capAtOne(tx);
      const source = await createMonitor({
        ctx,
        input: input(`${TEST_PREFIX}-clone-cap`),
      });

      await expect(
        cloneMonitor({ ctx, input: { id: source.id } }),
      ).rejects.toBeInstanceOf(LimitExceededError);
    });
  });
});

describe("group scopes", () => {
  test("rejects other-group key", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-pages",
          userId: 1,
          scopes: ["pages:write"],
        }),
        db: tx,
      };
      await expect(
        createMonitor({
          ctx,
          input: {
            name: `${TEST_PREFIX}-other-group`,
            jobType: "http",
            url: "https://example.com",
            method: "GET",
            headers: [],
            assertions: [],
            active: false,
          },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        listMonitors({ ctx, input: { limit: 100, offset: 0, order: "desc" } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("monitors:read and legacy read list, monitors:write creates", async () => {
    await withTestTransaction(async (tx) => {
      for (const scopes of [["monitors:read"], ["read"]] as const) {
        const ctx = {
          ...makeApiKeyCtx(teamCtx.workspace, {
            keyId: "k-read",
            userId: 1,
            scopes: [...scopes],
          }),
          db: tx,
        };
        await expect(
          listMonitors({
            ctx,
            input: { limit: 100, offset: 0, order: "desc" },
          }),
        ).resolves.toBeDefined();
      }
      const ctx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-monitors",
          userId: 1,
          scopes: ["monitors:write"],
        }),
        db: tx,
      };
      await expect(
        listMonitors({ ctx, input: { limit: 100, offset: 0, order: "desc" } }),
      ).resolves.toBeDefined();
      const row = await createMonitor({
        ctx,
        input: {
          name: `${TEST_PREFIX}-group-write`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });
      expect(row.id).toBeGreaterThan(0);
    });
  });
});

describe("duplicate regions", () => {
  async function storedRegions(tx: DrizzleTx, id: number) {
    const row = await tx
      .select({ regions: monitor.regions })
      .from(monitor)
      .where(eq(monitor.id, id))
      .get();
    return row?.regions;
  }

  async function create(ctx: ServiceContext, regions: string[]) {
    return createMonitor({
      ctx,
      input: {
        name: `${TEST_PREFIX}-dup-regions`,
        jobType: "http",
        url: "https://example.com",
        method: "GET",
        headers: [],
        assertions: [],
        active: false,
        regions,
      },
    });
  }

  test("create stores each region once, in first-seen order", async () => {
    await withTestTransaction(async (tx) => {
      const row = await create({ ...teamCtx, db: tx }, [
        "iad",
        "ams",
        "iad",
        "ams",
      ]);
      expect(await storedRegions(tx, row.id)).toBe("iad,ams");
    });
  });

  test("a duplicate does not count against max-regions", async () => {
    await withTestTransaction(async (tx) => {
      const ctx: ServiceContext = {
        ...teamCtx,
        db: tx,
        workspace: {
          ...teamCtx.workspace,
          limits: { ...teamCtx.workspace.limits, "max-regions": 2 },
        },
      };
      const row = await create(ctx, ["ams", "iad", "ams"]);
      expect(await storedRegions(tx, row.id)).toBe("ams,iad");
    });
  });

  test("updateMonitorConfig stores each region once", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await create(ctx, ["ams"]);
      await updateMonitorConfig({
        ctx,
        input: { id: row.id, regions: ["gru", "gru", "ams"] },
      });
      expect(await storedRegions(tx, row.id)).toBe("gru,ams");
    });
  });

  test("updateMonitorSchedulingRegions stores each region once", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await create(ctx, ["ams"]);
      await updateMonitorSchedulingRegions({
        ctx,
        input: {
          id: row.id,
          regions: ["iad", "ams", "iad"],
          periodicity: "10m",
          privateLocations: [],
        },
      });
      expect(await storedRegions(tx, row.id)).toBe("iad,ams");
    });
  });

  // hkg is retired: no plan lists it and no form shows it.
  async function createWithRetiredRegion(tx: DrizzleTx, ctx: ServiceContext) {
    const row = await create(ctx, ["ams"]);
    await tx
      .update(monitor)
      .set({ regions: "ams,hkg" })
      .where(eq(monitor.id, row.id));
    return row;
  }

  test("updateMonitorSchedulingRegions drops a stored retired region", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createWithRetiredRegion(tx, ctx);
      await updateMonitorSchedulingRegions({
        ctx,
        input: {
          id: row.id,
          regions: ["ams", "hkg", "iad"],
          periodicity: "10m",
          privateLocations: [],
        },
      });
      expect(await storedRegions(tx, row.id)).toBe("ams,iad");
    });
  });

  test("updateMonitorConfig drops a stored retired region", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createWithRetiredRegion(tx, ctx);
      await updateMonitorConfig({
        ctx,
        input: { id: row.id, regions: ["ams", "hkg"] },
      });
      expect(await storedRegions(tx, row.id)).toBe("ams");
    });
  });

  test("adding a retired region is still rejected", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await create(ctx, ["ams"]);
      await expect(
        updateMonitorSchedulingRegions({
          ctx,
          input: {
            id: row.id,
            regions: ["ams", "hkg"],
            periodicity: "10m",
            privateLocations: [],
          },
        }),
      ).rejects.toThrow(LimitExceededError);
    });
  });

  test("a retired region in the workspace's list cannot be newly selected", async () => {
    await withTestTransaction(async (tx) => {
      const ctx: ServiceContext = {
        ...teamCtx,
        db: tx,
        workspace: {
          ...teamCtx.workspace,
          limits: {
            ...teamCtx.workspace.limits,
            regions: [...teamCtx.workspace.limits.regions, "hkg"],
          },
        },
      };
      await expect(create(ctx, ["ams", "hkg"])).rejects.toThrow(
        LimitExceededError,
      );

      const row = await create(ctx, ["ams"]);
      await expect(
        updateMonitorConfig({
          ctx,
          input: { id: row.id, regions: ["ams", "hkg"] },
        }),
      ).rejects.toThrow(LimitExceededError);
    });
  });

  // A workspace whose stored region list lacks a region create gave a monitor.
  async function createOutsideRegionList(tx: DrizzleTx) {
    const row = await create({ ...teamCtx, db: tx }, ["ams", "koyeb_fra"]);
    const ctx: ServiceContext = {
      ...teamCtx,
      db: tx,
      workspace: {
        ...teamCtx.workspace,
        limits: { ...teamCtx.workspace.limits, regions: ["ams", "iad"] },
      },
    };
    return { row, ctx };
  }

  test("a region the monitor already has is not checked against the plan", async () => {
    await withTestTransaction(async (tx) => {
      const { row, ctx } = await createOutsideRegionList(tx);
      await updateMonitorSchedulingRegions({
        ctx,
        input: {
          id: row.id,
          regions: ["ams", "koyeb_fra", "iad"],
          periodicity: "5m",
          privateLocations: [],
        },
      });
      expect(await storedRegions(tx, row.id)).toBe("ams,koyeb_fra,iad");

      await updateMonitorConfig({
        ctx,
        input: { id: row.id, regions: ["koyeb_fra"] },
      });
      expect(await storedRegions(tx, row.id)).toBe("koyeb_fra");
    });
  });

  test("adding a region outside the plan is still rejected", async () => {
    await withTestTransaction(async (tx) => {
      const { row, ctx } = await createOutsideRegionList(tx);
      await expect(
        updateMonitorSchedulingRegions({
          ctx,
          input: {
            id: row.id,
            regions: ["ams", "koyeb_fra", "koyeb_par"],
            periodicity: "10m",
            privateLocations: [],
          },
        }),
      ).rejects.toThrow(LimitExceededError);
    });
  });

  test("gcp regions are gated behind the gcp-regions feature flag", async () => {
    const processEnv: Record<string, string | undefined> = process.env;
    const saved = processEnv.OPENSTATUS_FEATURES;
    try {
      processEnv.OPENSTATUS_FEATURES = "alerts";
      await withTestTransaction(async (tx) => {
        const ctx = { ...teamCtx, db: tx };
        await expect(create(ctx, ["gcp_me-central1"])).rejects.toThrow(
          ForbiddenError,
        );

        const row = await create(ctx, ["ams"]);
        await expect(
          updateMonitorSchedulingRegions({
            ctx,
            input: {
              id: row.id,
              regions: ["ams", "gcp_me-central1"],
              periodicity: "10m",
              privateLocations: [],
            },
          }),
        ).rejects.toThrow(ForbiddenError);

        for (let i = 0; i < 20; i++) {
          const { regions } = pickDefaultRegions(ctx.workspace);
          expect(regions.some((r) => r.startsWith("gcp_"))).toBe(false);
        }

        // Enabled via env override
        processEnv.OPENSTATUS_FEATURES = "alerts,gcp-regions";
        const gcpRow = await create(ctx, ["gcp_me-central1"]);
        expect(await storedRegions(tx, gcpRow.id)).toBe("gcp_me-central1");
      });

      // Enabled for workspace 1 without env override
      processEnv.OPENSTATUS_FEATURES = "alerts";
      await withTestTransaction(async (tx) => {
        const ws1 = await tx
          .select()
          .from(workspace)
          .where(eq(workspace.id, 1))
          .get();
        if (!ws1) {
          throw new Error("Expected seeded workspace 1");
        }
        const ctx: ServiceContext = {
          ...teamCtx,
          db: tx,
          workspace: {
            ...teamCtx.workspace,
            id: 1,
          },
        };
        const gcpRow = await create(ctx, ["gcp_me-central1"]);
        expect(await storedRegions(tx, gcpRow.id)).toBe("gcp_me-central1");
      });
    } finally {
      if (saved === undefined) delete processEnv.OPENSTATUS_FEATURES;
      else processEnv.OPENSTATUS_FEATURES = saved;
    }
  });
});

describe("pausing or deleting a monitor resolves its open outage", () => {
  async function failingMonitor(tx: DrizzleTx, ctx: ServiceContext) {
    const row = await createMonitor({
      ctx,
      input: {
        name: `${TEST_PREFIX}-failing`,
        jobType: "http",
        url: "https://example.com",
        method: "GET",
        headers: [],
        assertions: [],
        active: true,
      },
    });
    await tx
      .update(monitor)
      .set({ status: "error" })
      .where(eq(monitor.id, row.id));
    const incident = await tx
      .insert(monitorIncidentTable)
      .values({
        workspaceId: ctx.workspace.id,
        monitorId: row.id,
        startedAt: new Date(Date.now() - 60_000),
      })
      .returning()
      .get();
    return { monitorId: row.id, incidentId: incident.id };
  }

  async function expectAutoResolved(
    tx: DrizzleTx,
    ctx: ServiceContext,
    incidentId: number,
  ) {
    const incident = await getMonitorIncident({
      ctx: { ...ctx, db: tx },
      input: { id: incidentId },
    });
    expect(incident.resolvedAt).toBeInstanceOf(Date);
    expect(incident.autoResolved).toBe(true);
    expect(incident.resolvedBy).toBeNull();
    await expectAuditRow({
      workspaceId: ctx.workspace.id,
      action: "monitor_incident.update",
      entityType: "monitor_incident",
      entityId: incidentId,
      db: tx,
    });
  }

  test("updateMonitorConfig pause resolves and resets the monitor status", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      const updated = await updateMonitorConfig({
        ctx,
        input: { id: monitorId, active: false },
      });

      expect(updated.status).toBe("active");
      await expectAutoResolved(tx, ctx, incidentId);
    });
  });

  test("a pause clears the region statuses, so resuming starts from fresh checks", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId } = await failingMonitor(tx, ctx);
      await tx.insert(monitorStatusTable).values({
        monitorId,
        region: "ams",
        status: "error",
        cronTimestamp: Date.now(),
      });

      await updateMonitorConfig({
        ctx,
        input: { id: monitorId, active: false },
      });

      const regions = await tx
        .select({ status: monitorStatusTable.status })
        .from(monitorStatusTable)
        .where(eq(monitorStatusTable.monitorId, monitorId))
        .all();
      expect(regions.map((r) => r.status)).toEqual(["active"]);
    });
  });

  test("bulkUpdateMonitors leaves an already paused monitor as it is", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId } = await failingMonitor(tx, ctx);
      await tx
        .update(monitor)
        .set({ active: false })
        .where(eq(monitor.id, monitorId));

      await bulkUpdateMonitors({
        ctx,
        input: { ids: [monitorId], active: false },
      });

      const row = await tx
        .select({ status: monitor.status })
        .from(monitor)
        .where(eq(monitor.id, monitorId))
        .get();
      expect(row?.status).toBe("error");
    });
  });

  test("updateMonitorConfig without a pause leaves the outage open", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      await updateMonitorConfig({
        ctx,
        input: { id: monitorId, name: `${TEST_PREFIX}-renamed` },
      });

      const incident = await getMonitorIncident({
        ctx,
        input: { id: incidentId },
      });
      expect(incident.resolvedAt).toBeNull();
    });
  });

  test("updateMonitorGeneral pause resolves", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      await updateMonitorGeneral({
        ctx,
        input: {
          id: monitorId,
          name: `${TEST_PREFIX}-failing`,
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: false,
        },
      });

      await expectAutoResolved(tx, ctx, incidentId);
    });
  });

  test("bulkUpdateMonitors pause resolves", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      await bulkUpdateMonitors({
        ctx,
        input: { ids: [monitorId], active: false },
      });

      const row = await tx
        .select({ status: monitor.status })
        .from(monitor)
        .where(eq(monitor.id, monitorId))
        .get();
      expect(row?.status).toBe("active");
      await expectAutoResolved(tx, ctx, incidentId);
    });
  });

  test("deleteMonitor resolves", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      await deleteMonitor({ ctx, input: { id: monitorId } });

      await expectAutoResolved(tx, ctx, incidentId);
    });
  });

  test("deleteMonitors resolves", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { monitorId, incidentId } = await failingMonitor(tx, ctx);

      await deleteMonitors({ ctx, input: { ids: [monitorId] } });

      await expectAutoResolved(tx, ctx, incidentId);
    });
  });
});

describe("region status rows follow the monitor's regions", () => {
  async function createWithStatuses(ctx: ServiceContext, tx: DrizzleTx) {
    const row = await createMonitor({
      ctx,
      input: {
        name: `${TEST_PREFIX}-region-status`,
        jobType: "http",
        url: "https://example.com",
        method: "GET",
        headers: [],
        assertions: [],
        active: true,
        regions: ["ams", "iad"],
      },
    });
    await tx
      .insert(monitorStatusTable)
      .values([
        { monitorId: row.id, region: "ams", status: "error" },
        { monitorId: row.id, region: "iad", status: "error" },
      ])
      .run();
    return row;
  }

  async function statusRegionsOf(tx: DrizzleTx, id: number) {
    const rows = await tx
      .select({ region: monitorStatusTable.region })
      .from(monitorStatusTable)
      .where(eq(monitorStatusTable.monitorId, id))
      .all();
    return rows.map((r) => r.region).sort();
  }

  test("updateMonitorSchedulingRegions drops the rows of removed regions", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createWithStatuses(ctx, tx);

      await updateMonitorSchedulingRegions({
        ctx,
        input: {
          id: row.id,
          regions: ["iad", "gru"],
          periodicity: "10m",
          privateLocations: [],
        },
      });

      expect(await statusRegionsOf(tx, row.id)).toEqual(["iad"]);
    });
  });

  test("updateMonitorConfig drops the rows of removed regions", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createWithStatuses(ctx, tx);

      await updateMonitorConfig({
        ctx,
        input: { id: row.id, regions: ["gru"] },
      });

      expect(await statusRegionsOf(tx, row.id)).toEqual([]);
    });
  });

  test("an update that leaves the regions alone keeps every row", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const row = await createWithStatuses(ctx, tx);

      await updateMonitorConfig({
        ctx,
        input: { id: row.id, timeout: 20_000 },
      });

      expect(await statusRegionsOf(tx, row.id)).toEqual(["ams", "iad"]);
    });
  });
});
