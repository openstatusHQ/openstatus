import { and, eq, inArray } from "@openstatus/db";
import {
  auditLog,
  pageSubscriber,
  pageSubscriberToPageComponent,
} from "@openstatus/db/src/schema";
import {
  createPage,
  createPageComponent,
} from "@openstatus/db/src/test/factories";
import type { PhaseResult } from "@openstatus/importers";
import { beforeAll, describe, expect, test, vi } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { writeSubscribersPhase } from "../phase-writers";

let teamCtx: ServiceContext;

beforeAll(async () => {
  const team = await createWorkspaceFixture("team");
  teamCtx = makeUserCtx(team.workspace, { userId: team.userId });
});

function phaseOf(
  subscribers: { email: string; confirmed?: boolean; components?: string[] }[],
): PhaseResult {
  return {
    phase: "subscribers",
    status: "completed",
    resources: subscribers.map(({ email, confirmed, components }, i) => ({
      sourceId: `sub_${i}`,
      name: email,
      status: "created",
      data: {
        email,
        pageId: 0,
        confirmed: confirmed ?? true,
        sourceComponentIds: components ?? [],
      },
    })),
  };
}

async function setup(tx: DB) {
  const ctx = { ...teamCtx, db: tx };
  const page = await createPage(ctx.workspace.id, {}, tx);
  const [api, web] = [
    await createPageComponent(ctx.workspace.id, page.id, {}, tx),
    await createPageComponent(ctx.workspace.id, page.id, {}, tx),
  ];
  const components = new Map([
    ["api", api.id],
    ["web", web.id],
  ]);
  return {
    page,
    api,
    web,
    run: (phase: PhaseResult) =>
      writeSubscribersPhase(
        { ctx, tx, provider: "statuspage" },
        phase,
        page.id,
        components,
      ),
    subscribers: () =>
      tx
        .select()
        .from(pageSubscriber)
        .where(eq(pageSubscriber.pageId, page.id))
        .all(),
    linksOf: async (id: number | undefined) =>
      (
        await tx
          .select()
          .from(pageSubscriberToPageComponent)
          .where(eq(pageSubscriberToPageComponent.pageSubscriberId, id ?? 0))
          .all()
      )
        .map((link) => link.pageComponentId)
        .sort((a, b) => a - b),
    auditsOf: (ids: number[]) =>
      tx
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, ctx.workspace.id),
            eq(auditLog.action, "page_subscriber.create"),
            inArray(auditLog.entityId, ids.map(String)),
          ),
        )
        .all(),
  };
}

const statuses = (phase: PhaseResult) => phase.resources.map((r) => r.status);

describe("writeSubscribersPhase", () => {
  test("creates subscribers with their links and one audit row each", async () => {
    await withTestTransaction(async (tx) => {
      const { page, api, web, run, subscribers, linksOf, auditsOf } =
        await setup(tx);
      const phase = phaseOf([
        { email: "One@Example.com", components: ["api", "web", "unknown"] },
        { email: "two@example.com", confirmed: false },
      ]);
      await run(phase);

      expect(phase.status).toBe("completed");
      expect(statuses(phase)).toEqual(["created", "created"]);
      const rows = await subscribers();
      const [one, two] = phase.resources.map((r) =>
        rows.find((row) => row.id === r.openstatusId),
      );
      expect(one).toMatchObject({ email: "one@example.com", source: "import" });
      expect(one?.acceptedAt).toBeInstanceOf(Date);
      expect(two).toMatchObject({ email: "two@example.com", acceptedAt: null });
      expect(one?.token).not.toBe(two?.token);
      expect(await linksOf(one?.id)).toEqual([api.id, web.id]);
      expect(await linksOf(two?.id)).toEqual([]);

      const audits = await auditsOf(rows.map((row) => row.id));
      expect(audits).toHaveLength(2);
      const audit = audits.find((a) => a.entityId === String(one?.id));
      expect(audit?.metadata).toMatchObject({
        sourceId: "sub_0",
        pageId: page.id,
        email: "one@example.com",
      });
      expect(audit?.after).not.toHaveProperty("token");
    });
  });

  test("skips known and repeated emails but adds their missing links", async () => {
    await withTestTransaction(async (tx) => {
      const { api, web, run, subscribers, linksOf, auditsOf } = await setup(tx);
      const first = phaseOf([{ email: "known@example.com" }]);
      await run(first);
      const knownId = first.resources[0].openstatusId;
      await tx
        .update(pageSubscriber)
        .set({ unsubscribedAt: new Date() })
        .where(eq(pageSubscriber.id, Number(knownId)));

      const phase = phaseOf([
        { email: "known@example.com", components: ["api"] },
        { email: "new@example.com", components: ["api"] },
        { email: "NEW@example.com", components: ["api", "web"] },
      ]);
      await run(phase);

      expect(statuses(phase)).toEqual(["skipped", "created", "skipped"]);
      expect(phase.status).toBe("partial");
      const [known, created, repeated] = phase.resources;
      expect(known.openstatusId).toBe(knownId);
      expect(repeated.openstatusId).toBe(created.openstatusId);
      expect(await linksOf(Number(knownId))).toEqual([api.id]);
      expect(await linksOf(Number(created.openstatusId))).toEqual([
        api.id,
        web.id,
      ]);
      const rows = await subscribers();
      expect(rows).toHaveLength(2);
      expect(await auditsOf(rows.map((row) => row.id))).toHaveLength(2);
    });
  });

  test("a subscriber that cannot be written fails alone", async () => {
    await withTestTransaction(async (tx) => {
      const { page, run, subscribers, auditsOf } = await setup(tx);
      // the lookup is case-sensitive, the unique index is not
      await tx.insert(pageSubscriber).values({
        email: "Mixed@Example.com",
        pageId: page.id,
        channelType: "email",
      });
      const phase = phaseOf([
        { email: "before@example.com" },
        { email: "mixed@example.com" },
        { email: "after@example.com" },
      ]);
      await run(phase);

      expect(statuses(phase)).toEqual(["created", "failed", "created"]);
      expect(phase.resources[1].error).toBeTruthy();
      expect(phase.status).toBe("partial");
      const rows = await subscribers();
      expect(rows).toHaveLength(3);
      expect(await auditsOf(rows.map((row) => row.id))).toHaveLength(2);
    });
  });

  test("writes in chunks, not once per subscriber", async () => {
    await withTestTransaction(async (tx) => {
      const { run, subscribers, auditsOf } = await setup(tx);
      const emails = Array.from({ length: 250 }, (_, i) => ({
        email: `bulk-${i}@example.com`,
        components: ["api"],
      }));
      const insert = vi.spyOn(tx, "insert");
      const phase = phaseOf(emails);
      await run(phase);

      // subscribers, links and audit rows for each of 3 chunks
      expect(insert).toHaveBeenCalledTimes(9);
      expect(new Set(statuses(phase))).toEqual(new Set(["created"]));
      const rows = await subscribers();
      expect(rows).toHaveLength(250);
      expect(await auditsOf(rows.map((row) => row.id))).toHaveLength(250);

      insert.mockClear();
      const rerun = phaseOf(emails.map(({ email }) => ({ email })));
      await run(rerun);
      expect(insert).not.toHaveBeenCalled();
      expect(rerun.resources.map((r) => r.openstatusId)).toEqual(
        phase.resources.map((r) => r.openstatusId),
      );
    });
  });
});
