import { eq } from "@openstatus/db";
import {
  monitor,
  monitorIncidentTable,
  page,
  pageComponent,
  slaPolicy,
  slaReport,
} from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import { ConflictError, ForbiddenError, ValidationError } from "../../errors";
import { deletePage } from "../../page/delete";
import { createSlaReport } from "../create";
import { deleteSlaReport } from "../delete";
import { getSlaReport, listSlaReports } from "../list";
import { publishSlaReport } from "../publish";
import { updateSlaReport } from "../update";

const HOUR = 3_600_000;
let ctx: ServiceContext;
let userId: number;
let outsiderId: number;

beforeAll(async () => {
  process.env.OPENSTATUS_FEATURES = "sla-policy";
  const team = await createWorkspaceFixture("team");
  userId = team.userId;
  ctx = makeUserCtx(team.workspace, { userId });
  outsiderId = (await createWorkspaceFixture("team")).userId;
});

type Tx = Parameters<Parameters<typeof withTestTransaction>[0]>[0];

const now = new Date();
const lastMonth = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10),
);
const period = lastMonth.toISOString().slice(0, 7);
const currentPeriod = now.toISOString().slice(0, 7);

/** A page with one monitor component, down for `downHours` last month. */
async function setup(tx: Tx, downHours: number, withPolicy = true) {
  const policy = withPolicy
    ? await tx
        .insert(slaPolicy)
        .values({
          workspaceId: ctx.workspace.id,
          name: "Enterprise",
          type: "page",
          target: 99_500,
          configuration: {},
        })
        .returning()
        .get()
    : null;
  const p = await tx
    .insert(page)
    .values({
      workspaceId: ctx.workspace.id,
      title: "Acme",
      description: "",
      slug: `sla-report-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      customDomain: "",
      slaPolicyId: policy?.id ?? null,
      createdAt: new Date(now.getTime() - 120 * 24 * HOUR),
    })
    .returning()
    .get();
  const m = await tx
    .insert(monitor)
    .values({
      workspaceId: ctx.workspace.id,
      active: true,
      url: "https://example.com",
      name: "svc-sla-report",
      periodicity: "10m",
      regions: "ams",
      jobType: "http",
    })
    .returning()
    .get();
  await tx.insert(pageComponent).values({
    workspaceId: ctx.workspace.id,
    pageId: p.id,
    name: "API",
    type: "monitor",
    monitorId: m.id,
  });
  await tx.insert(monitorIncidentTable).values({
    workspaceId: ctx.workspace.id,
    monitorId: m.id,
    startedAt: lastMonth,
    resolvedAt: new Date(lastMonth.getTime() + downHours * HOUR),
  });
  // excused: listed in the report, never counted
  await tx.insert(monitorIncidentTable).values({
    workspaceId: ctx.workspace.id,
    monitorId: m.id,
    startedAt: new Date(lastMonth.getTime() + 48 * HOUR),
    resolvedAt: new Date(lastMonth.getTime() + 50 * HOUR),
    excusedAt: now,
    excusedReason: "Planned maintenance",
  });
  return { page: p, subject: { type: "page" as const, entityId: p.id } };
}

describe("sla reports", () => {
  test("the live figures list counted and excused outages", async () => {
    await withTestTransaction(async (tx) => {
      const { subject } = await setup(tx, 2);
      const res = await getSlaReport({
        ctx: { ...ctx, db: tx },
        input: { ...subject, period },
      });
      expect(res.draft).toBeNull();
      expect(res.published).toEqual([]);
      expect(res.live).toMatchObject({
        entity: { name: "Acme" },
        policy: { name: "Enterprise", target: 99_500 },
        measure: "outages",
        downtimeMs: 2 * HOUR,
        met: true,
        closed: true,
      });
      expect(res.live.outages).toHaveLength(1);
      expect(res.live.outages[0]).toMatchObject({
        component: "API",
        weight: 1,
      });
      expect(res.live.excused).toEqual([
        expect.objectContaining({
          component: "API",
          reason: "Planned maintenance",
        }),
      ]);
    });
  });

  test("a page without a policy has no report", async () => {
    await withTestTransaction(async (tx) => {
      const { subject } = await setup(tx, 2, false);
      await expect(
        createSlaReport({
          ctx: { ...ctx, db: tx },
          input: { ...subject, period },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  test("publishing freezes the figures, numbers the version and records the recipients", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { page: p, subject } = await setup(tx, 2);
      const draft = await createSlaReport({
        ctx: c,
        input: { ...subject, period, notes: "Quiet month." },
      });
      expect(draft.snapshot).toBeNull();
      await expect(
        createSlaReport({ ctx: c, input: { ...subject, period } }),
      ).rejects.toBeInstanceOf(ConflictError);

      const published = await publishSlaReport({
        ctx: c,
        input: { id: draft.id, recipientUserIds: [userId] },
      });
      expect(published.publishedAt).not.toBeNull();
      expect(published.snapshot).toMatchObject({
        version: 1,
        type: "page",
        entity: { name: "Acme" },
        downtimeMs: 2 * HOUR,
        met: true,
      });
      expect(published.snapshot?.sentTo.map((r) => r.userId)).toEqual([userId]);
      expect(published.snapshot?.from).toBeInstanceOf(Date);
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "sla_report.publish",
        entityType: "sla_report",
        entityId: published.id,
        db: tx,
      });

      // a published report is a record
      await expect(
        updateSlaReport({ ctx: c, input: { id: published.id, notes: "x" } }),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        deleteSlaReport({ ctx: c, input: { id: published.id } }),
      ).rejects.toBeInstanceOf(ConflictError);

      // a later rename and a late excuse leave it untouched
      await tx.update(page).set({ title: "Renamed" }).where(eq(page.id, p.id));
      await tx
        .update(monitorIncidentTable)
        .set({ excusedAt: now })
        .where(eq(monitorIncidentTable.workspaceId, ctx.workspace.id));
      const after = await getSlaReport({
        ctx: c,
        input: { ...subject, period },
      });
      expect(after.live.downtimeMs).toBe(0);
      expect(after.live.entity.name).toBe("Renamed");
      expect(after.published[0].snapshot).toMatchObject({
        entity: { name: "Acme" },
        downtimeMs: 2 * HOUR,
      });

      // the next version starts from the published notes
      const next = await createSlaReport({
        ctx: c,
        input: { ...subject, period },
      });
      expect(next.notes).toBe("Quiet month.");
      const second = await publishSlaReport({
        ctx: c,
        input: { id: next.id, recipientUserIds: [] },
      });
      expect(second.snapshot?.version).toBe(2);
      const all = await listSlaReports({ ctx: c, input: subject });
      expect(all.map((r) => r.snapshot?.version)).toEqual([2, 1]);
    });
  });

  test("a missed period needs notes, an open one cannot be published", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { subject } = await setup(tx, 6);
      const draft = await createSlaReport({
        ctx: c,
        input: { ...subject, period },
      });
      const publish = (id: number) =>
        publishSlaReport({ ctx: c, input: { id, recipientUserIds: [] } });
      await expect(publish(draft.id)).rejects.toThrow(/notes/);
      await updateSlaReport({
        ctx: c,
        input: { id: draft.id, notes: "Failover did not complete." },
      });
      expect((await publish(draft.id)).snapshot?.met).toBe(false);

      const open = await createSlaReport({
        ctx: c,
        input: { ...subject, period: currentPeriod },
      });
      await expect(publish(open.id)).rejects.toThrow(/not ended/);
    });
  });

  test("recipients must be members of the workspace", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { subject } = await setup(tx, 1);
      const draft = await createSlaReport({
        ctx: c,
        input: { ...subject, period },
      });
      await expect(
        publishSlaReport({
          ctx: c,
          input: { id: draft.id, recipientUserIds: [outsiderId] },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  test("deleting a page drops its drafts and keeps its publications", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const { page: p, subject } = await setup(tx, 1);
      const first = await createSlaReport({
        ctx: c,
        input: { ...subject, period },
      });
      await publishSlaReport({
        ctx: c,
        input: { id: first.id, recipientUserIds: [] },
      });
      await createSlaReport({ ctx: c, input: { ...subject, period } });
      await deletePage({ ctx: c, input: { id: p.id } });
      const rows = await tx
        .select()
        .from(slaReport)
        .where(eq(slaReport.entityId, p.id))
        .all();
      expect(rows).toHaveLength(1);
      expect(rows[0].publishedAt).not.toBeNull();
    });
  });

  test("rejects read-only actor", async () => {
    const readOnlyCtx = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-read",
      userId: 1,
      scopes: ["read"],
    });
    await expect(
      createSlaReport({
        ctx: readOnlyCtx,
        input: { type: "page", entityId: 1, period },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      publishSlaReport({
        ctx: readOnlyCtx,
        input: { id: 1, recipientUserIds: [] },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
