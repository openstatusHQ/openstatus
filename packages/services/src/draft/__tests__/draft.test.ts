import { and, db, eq, inArray, like, not } from "@openstatus/db";
import {
  auditLog,
  draft,
  event,
  maintenance,
  maintenanceUpdate,
  outbox,
  page,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../errors";
import { createMaintenance as runCreateMaintenance } from "../../maintenance/create";
import { addStatusReportUpdate as runAddStatusReportUpdate } from "../../status-report/add-update";
import { createStatusReport as runCreateStatusReport } from "../../status-report/create";
import { findDraftable, listDraftables } from "../define";
import { discardDraft } from "../discard";
import type { DraftableVerb } from "../draftable";
import { getDraft, listDrafts } from "../list";
import { publishDraft } from "../publish";
import {
  addMaintenanceUpdate,
  addStatusReportUpdate,
  createMaintenance,
  createStatusReport,
  resolveStatusReport,
  updateMaintenance,
  updateStatusReport,
} from "../registry";
import { sweepDrafts } from "../sweep";
import { updateDraft } from "../update";

const TEST_PREFIX = "svc-draft-test";

let userCtx: ServiceContext;
let draftKeyCtx: ServiceContext;
let writeKeyCtx: ServiceContext;
let readKeyCtx: ServiceContext;
let otherGroupKeyCtx: ServiceContext;
let pageId: number;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  userCtx = makeUserCtx(workspace, { userId });
  draftKeyCtx = makeApiKeyCtx(workspace, {
    keyId: `${TEST_PREFIX}-draft`,
    userId,
    scopes: ["incidents:draft"],
  });
  writeKeyCtx = makeApiKeyCtx(workspace, {
    keyId: `${TEST_PREFIX}-write`,
    userId,
    scopes: ["incidents:write"],
  });
  readKeyCtx = makeApiKeyCtx(workspace, {
    keyId: `${TEST_PREFIX}-read`,
    scopes: ["incidents:read"],
  });
  otherGroupKeyCtx = makeApiKeyCtx(workspace, {
    keyId: `${TEST_PREFIX}-monitors`,
    scopes: ["monitors:write"],
  });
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
});

const on = (ctx: ServiceContext, tx: DB): ServiceContext => ({
  ...ctx,
  db: tx,
});

/** What a visitor, a webhook receiver or a subscriber could see of the workspace. */
async function publicState(tx: DB) {
  const workspaceId = userCtx.workspace.id;
  const reports = await tx
    .select({ id: statusReport.id })
    .from(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId))
    .all();
  const maintenances = await tx
    .select({ id: maintenance.id })
    .from(maintenance)
    .where(eq(maintenance.workspaceId, workspaceId))
    .all();
  const reportIds = reports.map((r) => r.id);
  const maintenanceIds = maintenances.map((m) => m.id);
  const reportUpdates =
    reportIds.length > 0
      ? await tx
          .select({ id: statusReportUpdate.id })
          .from(statusReportUpdate)
          .where(inArray(statusReportUpdate.statusReportId, reportIds))
          .all()
      : [];
  const maintenanceUpdates =
    maintenanceIds.length > 0
      ? await tx
          .select({ id: maintenanceUpdate.id })
          .from(maintenanceUpdate)
          .where(inArray(maintenanceUpdate.maintenanceId, maintenanceIds))
          .all()
      : [];
  const events = await tx
    .select({ type: event.type })
    .from(event)
    .where(
      and(eq(event.workspaceId, workspaceId), not(like(event.type, "draft.%"))),
    )
    .orderBy(event.id)
    .all();
  const fanOut = await tx
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      and(
        eq(outbox.workspaceId, workspaceId),
        like(outbox.subjectKey, "%_update:%"),
      ),
    )
    .all();
  const audits = await tx
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.workspaceId, workspaceId),
        not(like(auditLog.action, "draft.%")),
      ),
    )
    .orderBy(auditLog.id)
    .all();
  return {
    reports: reportIds.length,
    reportUpdates: reportUpdates.length,
    maintenances: maintenanceIds.length,
    maintenanceUpdates: maintenanceUpdates.length,
    events: events.map((e) => e.type),
    fanOut: fanOut.length,
    audits: audits.map((a) => a.action),
  };
}

function seedReport(tx: DB) {
  return runCreateStatusReport({
    ctx: on(userCtx, tx),
    input: {
      title: `${TEST_PREFIX}-report`,
      status: "investigating",
      message: "We are looking into it.",
      date: new Date(),
      pageId,
      pageComponentIds: [],
    },
  });
}

function seedMaintenance(tx: DB) {
  return runCreateMaintenance({
    ctx: on(userCtx, tx),
    input: {
      title: `${TEST_PREFIX}-maintenance`,
      message: "Database upgrade.",
      from: new Date(Date.now() + 2 * 60 * 60 * 1000),
      to: new Date(Date.now() + 3 * 60 * 60 * 1000),
      pageId,
      pageComponentIds: [],
    },
  });
}

/** Make the subject look changed since the draft was saved, whatever the clock says. */
async function touchSubject(tx: DB, row: typeof draft.$inferSelect) {
  const later = new Date(Date.now() + 60_000);
  if (row.subjectType === "status_report" && row.subjectId !== null) {
    await tx
      .update(statusReport)
      .set({ updatedAt: later })
      .where(eq(statusReport.id, row.subjectId));
  }
  if (row.subjectType === "maintenance" && row.subjectId !== null) {
    await tx
      .update(maintenance)
      .set({ updatedAt: later })
      .where(eq(maintenance.id, row.subjectId));
  }
}

type Case<I> = {
  verb: DraftableVerb<I, unknown>;
  /** Rows the verb acts on, then its input. Runs inside the test transaction. */
  input: (tx: DB) => Promise<I>;
  /** The input a reviewer saves over the drafter's. */
  edited: (input: I) => I;
  /** A field of the edited input, to prove the edit is what was published. */
  editedField: keyof I & string;
};

/**
 * The five cases `pnpm check:drafts` requires of every registered verb. Keep
 * the test names: the check reads them.
 */
function describeDraftable<I>(name: string, c: Case<I>) {
  describe(name, () => {
    test("a draft credential's call stores a draft and writes nothing public", async () => {
      await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const before = await publicState(tx);

        const drafted = await c.verb({ ctx: on(draftKeyCtx, tx), input });

        expect(drafted.state).toBe("draft");
        if (drafted.state !== "draft") return;
        expect(drafted.draft.verb).toBe(name);
        expect(drafted.draft.status).toBe("pending");
        expect(drafted.draft.draftedBy).toBe("agent");
        expect(drafted.draft.summary).not.toBeNull();
        // no entity row, no entity event, no audit row of the entity, no fan-out
        expect(await publicState(tx)).toEqual(before);
      });
    });

    test("the verb itself refuses a draft credential", async () => {
      await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const before = await publicState(tx);
        // what a call that got past draftable() would reach
        await expect(
          findDraftable(name)?.run({ ctx: on(draftKeyCtx, tx), input }),
        ).rejects.toThrow(ForbiddenError);
        expect(await publicState(tx)).toEqual(before);
      });
    });

    test("the draft can be edited", async () => {
      await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const drafted = await c.verb({ ctx: on(draftKeyCtx, tx), input });
        if (drafted.state !== "draft") throw new Error("expected a draft");

        const next = c.edited(input);
        const updated = await updateDraft({
          ctx: on(draftKeyCtx, tx),
          input: {
            id: drafted.draft.id,
            input: next as Record<string, unknown>,
          },
        });

        expect(updated.input[c.editedField]).toEqual(
          JSON.parse(JSON.stringify(next))[c.editedField],
        );
        const audits = await tx
          .select()
          .from(auditLog)
          .where(
            and(
              eq(auditLog.entityType, "draft"),
              eq(auditLog.entityId, String(drafted.draft.id)),
            ),
          )
          .orderBy(auditLog.id)
          .all();
        expect(audits.map((a) => a.action)).toEqual([
          "draft.create",
          "draft.update",
        ]);
        // the drafter's original input stays in the log
        expect(audits[0]?.after?.input).toEqual(drafted.draft.input);
      });
    });

    test("publishing produces the same rows and events as a direct call", async () => {
      const direct = await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const before = await publicState(tx);
        const result = await c.verb({ ctx: on(writeKeyCtx, tx), input });
        expect(result.state).toBe("published");
        return { before, after: await publicState(tx) };
      });

      const published = await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const before = await publicState(tx);
        const drafted = await c.verb({ ctx: on(draftKeyCtx, tx), input });
        if (drafted.state !== "draft") throw new Error("expected a draft");

        // a draft credential cannot publish, its own draft included
        await expect(
          publishDraft({
            ctx: on(draftKeyCtx, tx),
            input: { id: drafted.draft.id },
          }),
        ).rejects.toThrow(ForbiddenError);

        const result = await publishDraft({
          ctx: on(userCtx, tx),
          input: { id: drafted.draft.id },
        });
        expect(result.draft.status).toBe("published");
        expect(result.draft.publishedBy).toBe(
          userCtx.actor.type === "user" ? userCtx.actor.userId : null,
        );
        const registration = findDraftable(name);
        if (registration?.result) {
          expect(result.draft.resultId).toEqual(expect.any(Number));
        }
        return { before, after: await publicState(tx) };
      });

      const delta = (run: typeof direct) => ({
        reports: run.after.reports - run.before.reports,
        reportUpdates: run.after.reportUpdates - run.before.reportUpdates,
        maintenances: run.after.maintenances - run.before.maintenances,
        maintenanceUpdates:
          run.after.maintenanceUpdates - run.before.maintenanceUpdates,
        events: run.after.events.slice(run.before.events.length),
        fanOut: run.after.fanOut - run.before.fanOut,
        audits: run.after.audits.slice(run.before.audits.length),
      });
      expect(delta(published)).toEqual(delta(direct));
      expect(delta(direct).audits.length).toBeGreaterThan(0);
    });

    test("a stale or expired draft is refused", async () => {
      await withTestTransaction(async (tx) => {
        const input = await c.input(tx);
        const drafted = await c.verb({ ctx: on(draftKeyCtx, tx), input });
        if (drafted.state !== "draft") throw new Error("expected a draft");
        const before = await publicState(tx);

        if (drafted.draft.subjectId !== null) {
          await touchSubject(tx, drafted.draft);
          await expect(
            publishDraft({
              ctx: on(userCtx, tx),
              input: { id: drafted.draft.id },
            }),
          ).rejects.toThrow(/changed after this draft was saved/);
          const stale = await getDraft({
            ctx: on(userCtx, tx),
            input: { id: drafted.draft.id },
          });
          expect(stale.stale).toBe(true);
          // an edit or a later expiry does not say the row was seen
          await updateDraft({
            ctx: on(userCtx, tx),
            input: {
              id: drafted.draft.id,
              input: stale.input,
              expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            },
          });
          expect(
            (
              await getDraft({
                ctx: on(userCtx, tx),
                input: { id: drafted.draft.id },
              })
            ).stale,
          ).toBe(true);
          // a model cannot say so for the person who publishes
          await expect(
            updateDraft({
              ctx: { ...on(userCtx, tx), via: "agent" },
              input: { id: drafted.draft.id, subjectReviewed: true },
            }),
          ).rejects.toThrow(ForbiddenError);
          // nor can a credential that may not publish
          await expect(
            updateDraft({
              ctx: on(draftKeyCtx, tx),
              input: { id: drafted.draft.id, subjectReviewed: true },
            }),
          ).rejects.toThrow(ForbiddenError);
          await updateDraft({
            ctx: on(userCtx, tx),
            input: { id: drafted.draft.id, subjectReviewed: true },
          });
          const saved = await getDraft({
            ctx: on(userCtx, tx),
            input: { id: drafted.draft.id },
          });
          expect(saved.stale).toBe(false);
        }

        await tx
          .update(draft)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(draft.id, drafted.draft.id));
        await expect(
          publishDraft({
            ctx: on(userCtx, tx),
            input: { id: drafted.draft.id },
          }),
        ).rejects.toThrow(/expired/);
        const listed = await listDrafts({ ctx: on(userCtx, tx) });
        expect(
          listed.items.find((d) => d.id === drafted.draft.id)?.expired,
        ).toBe(true);
        expect(await publicState(tx)).toEqual(before);
      });
    });
  });
}

describeDraftable("statusReport.create", {
  verb: createStatusReport,
  input: async () => ({
    title: `${TEST_PREFIX}-report`,
    status: "investigating" as const,
    message: "We are looking into it.",
    date: new Date(),
    pageId,
    pageComponentIds: [],
    notify: true,
  }),
  edited: (input) => ({ ...input, message: "Reworded by a reviewer." }),
  editedField: "message",
});

describeDraftable("statusReport.addUpdate", {
  verb: addStatusReportUpdate,
  input: async (tx) => ({
    statusReportId: (await seedReport(tx)).statusReport.id,
    status: "identified" as const,
    message: "We found the cause.",
    notify: true,
  }),
  edited: (input) => ({ ...input, message: "Reworded by a reviewer." }),
  editedField: "message",
});

describeDraftable("statusReport.resolve", {
  verb: resolveStatusReport,
  input: async (tx) => ({
    statusReportId: (await seedReport(tx)).statusReport.id,
    message: "Fixed.",
    notify: true,
  }),
  edited: (input) => ({ ...input, message: "Reworded by a reviewer." }),
  editedField: "message",
});

describeDraftable("statusReport.update", {
  verb: updateStatusReport,
  input: async (tx) => ({
    id: (await seedReport(tx)).statusReport.id,
    title: `${TEST_PREFIX}-renamed`,
  }),
  edited: (input) => ({ ...input, title: `${TEST_PREFIX}-renamed-again` }),
  editedField: "title",
});

describeDraftable("maintenance.create", {
  verb: createMaintenance,
  input: async () => ({
    title: `${TEST_PREFIX}-maintenance`,
    message: "Database upgrade.",
    from: new Date(Date.now() + 2 * 60 * 60 * 1000),
    to: new Date(Date.now() + 3 * 60 * 60 * 1000),
    pageId,
    pageComponentIds: [],
    notify: true,
  }),
  edited: (input) => ({ ...input, message: "Reworded by a reviewer." }),
  editedField: "message",
});

describeDraftable("maintenance.addUpdate", {
  verb: addMaintenanceUpdate,
  input: async (tx) => ({
    maintenanceId: (await seedMaintenance(tx)).maintenance.id,
    message: "Halfway there.",
    notify: true,
  }),
  edited: (input) => ({ ...input, message: "Reworded by a reviewer." }),
  editedField: "message",
});

describeDraftable("maintenance.update", {
  verb: updateMaintenance,
  input: async (tx) => ({
    id: (await seedMaintenance(tx)).maintenance.id,
    title: `${TEST_PREFIX}-renamed`,
  }),
  edited: (input) => ({ ...input, title: `${TEST_PREFIX}-renamed-again` }),
  editedField: "title",
});

test("every registered verb has a suite above", () => {
  expect(listDraftables().map((r) => r.verb)).toEqual([
    "statusReport.create",
    "statusReport.addUpdate",
    "statusReport.resolve",
    "statusReport.update",
    "maintenance.create",
    "maintenance.addUpdate",
    "maintenance.update",
  ]);
});

const reportInput = () => ({
  title: `${TEST_PREFIX}-report`,
  status: "investigating" as const,
  message: "We are looking into it.",
  date: new Date(),
  pageId,
  pageComponentIds: [],
});

describe("who drafts and who publishes", () => {
  test("a person and a write credential run the verb directly", async () => {
    await withTestTransaction(async (tx) => {
      for (const ctx of [userCtx, writeKeyCtx]) {
        const result = await createStatusReport({
          ctx: on(ctx, tx),
          input: reportInput(),
        });
        expect(result.state).toBe("published");
      }
      expect((await listDrafts({ ctx: on(userCtx, tx) })).items).toHaveLength(
        0,
      );
    });
  });

  test("draft: true stores the call for a person and for a write credential", async () => {
    await withTestTransaction(async (tx) => {
      const byUser = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      const byKey = await createStatusReport({
        ctx: on(writeKeyCtx, tx),
        input: reportInput(),
        draft: true,
      });
      expect(byUser.state).toBe("draft");
      expect(byKey.state).toBe("draft");
      if (byUser.state !== "draft" || byKey.state !== "draft") return;
      expect(byUser.draft.draftedBy).toBe("user");
      expect(byKey.draft.draftedBy).toBe("agent");

      // a write credential can publish, its own draft included
      const published = await publishDraft({
        ctx: on(writeKeyCtx, tx),
        input: { id: byKey.draft.id },
      });
      expect(published.draft.status).toBe("published");
    });
  });

  test("an agent turn always drafts and never publishes", async () => {
    await withTestTransaction(async (tx) => {
      const agentCtx: ServiceContext = { ...on(userCtx, tx), via: "agent" };
      const drafted = await createStatusReport({
        ctx: agentCtx,
        input: reportInput(),
      });
      expect(drafted.state).toBe("draft");
      if (drafted.state !== "draft") return;
      expect(drafted.draft.draftedBy).toBe("agent");

      await expect(
        publishDraft({ ctx: agentCtx, input: { id: drafted.draft.id } }),
      ).rejects.toThrow(ForbiddenError);

      // the same person, clicking, publishes; the verb's audit rows name the draft
      const published = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: drafted.draft.id },
      });
      const audit = await tx
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, "status_report.create"),
            eq(auditLog.entityId, String(published.draft.resultId)),
          ),
        )
        .get();
      expect(audit?.metadata).toMatchObject({ draftId: drafted.draft.id });
      expect(audit?.metadata).not.toHaveProperty("via");
      expect(audit?.actorType).toBe("user");
    });
  });

  test("read and other-group credentials can neither draft nor read drafts", async () => {
    await withTestTransaction(async (tx) => {
      const drafted = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: reportInput(),
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");

      await expect(
        createStatusReport({ ctx: on(readKeyCtx, tx), input: reportInput() }),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        createStatusReport({
          ctx: on(otherGroupKeyCtx, tx),
          input: reportInput(),
        }),
      ).rejects.toThrow(ForbiddenError);

      // a draft is unpublished text: read neither sees it nor changes it
      expect(await listDrafts({ ctx: on(readKeyCtx, tx) })).toEqual({
        items: [],
        totalSize: 0,
      });
      await expect(
        getDraft({ ctx: on(readKeyCtx, tx), input: { id: drafted.draft.id } }),
      ).rejects.toThrow(ForbiddenError);
      expect(
        (await listDrafts({ ctx: on(draftKeyCtx, tx) })).items,
      ).toHaveLength(1);
      await expect(
        discardDraft({
          ctx: on(readKeyCtx, tx),
          input: { id: drafted.draft.id },
        }),
      ).rejects.toThrow(ForbiddenError);

      expect(await listDrafts({ ctx: on(otherGroupKeyCtx, tx) })).toEqual({
        items: [],
        totalSize: 0,
      });
      await expect(
        getDraft({
          ctx: on(otherGroupKeyCtx, tx),
          input: { id: drafted.draft.id },
        }),
      ).rejects.toThrow(ForbiddenError);
    });
  });
});

const fanOutRows = (tx: DB) =>
  tx
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      and(
        eq(outbox.workspaceId, userCtx.workspace.id),
        like(outbox.subjectKey, "%_update:%"),
      ),
    )
    .all();

describe("subscriber fan-out", () => {
  test("the drafter's notify suggestion is followed at publish, never when saved", async () => {
    await withTestTransaction(async (tx) => {
      const drafted = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: { ...reportInput(), notify: true },
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");
      expect(await fanOutRows(tx)).toHaveLength(0);

      const published = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: drafted.draft.id },
      });
      expect(published.notified).toBe(true);
      expect(await fanOutRows(tx)).toHaveLength(1);
    });
  });

  test("the publisher's notify choice replaces the suggestion", async () => {
    await withTestTransaction(async (tx) => {
      const loud = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: { ...reportInput(), notify: true },
      });
      const quiet = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: { ...reportInput(), notify: false },
      });
      if (loud.state !== "draft" || quiet.state !== "draft") {
        throw new Error("expected drafts");
      }

      const silenced = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: loud.draft.id, notify: false },
      });
      expect(silenced.notified).toBe(false);
      expect(silenced.draft.input.notify).toBe(false);
      expect(await fanOutRows(tx)).toHaveLength(0);

      const announced = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: quiet.draft.id, notify: true },
      });
      expect(announced.notified).toBe(true);
      expect(announced.draft.input.notify).toBe(true);
      expect(await fanOutRows(tx)).toHaveLength(1);
    });
  });
});

describe("an expired draft", () => {
  test("is reopened by a later expiry, then published", async () => {
    await withTestTransaction(async (tx) => {
      const saved = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: reportInput(),
      });
      if (saved.state !== "draft") throw new Error("expected a draft");
      await tx
        .update(draft)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(draft.id, saved.draft.id));
      await expect(
        publishDraft({ ctx: on(userCtx, tx), input: { id: saved.draft.id } }),
      ).rejects.toThrow(/expired/);

      const reopened = await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: saved.draft.id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      expect(reopened.expired).toBe(false);
      const published = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: saved.draft.id },
      });
      expect(published.draft.status).toBe("published");
    });
  });
});

describe("publishing the version that was reviewed", () => {
  test("a draft edited after the publisher read it is refused, then published as read again", async () => {
    await withTestTransaction(async (tx) => {
      const saved = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: reportInput(),
      });
      if (saved.state !== "draft") throw new Error("expected a draft");
      const read = await getDraft({
        ctx: on(userCtx, tx),
        input: { id: saved.draft.id },
      });
      const edited = await updateDraft({
        ctx: on(draftKeyCtx, tx),
        input: {
          id: saved.draft.id,
          input: { ...read.input, message: "Rewritten since." },
        },
      });
      expect(edited.version).not.toBe(read.version);

      await expect(
        publishDraft({
          ctx: on(userCtx, tx),
          input: { id: saved.draft.id, version: read.version },
        }),
      ).rejects.toThrow(/edited after you read it/);
      const published = await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: saved.draft.id, version: edited.version },
      });
      expect(published.draft.status).toBe("published");
    });
  });
});

describe("two publishes of one draft", () => {
  test("only one of them runs the verb", async () => {
    const title = `${TEST_PREFIX}-race-${crypto.randomUUID().slice(0, 8)}`;
    const drafted = await createStatusReport({
      ctx: userCtx,
      input: { ...reportInput(), title },
      draft: true,
    });
    if (drafted.state !== "draft") throw new Error("expected a draft");
    try {
      const outcomes = await Promise.allSettled([
        publishDraft({ ctx: userCtx, input: { id: drafted.draft.id } }),
        publishDraft({ ctx: userCtx, input: { id: drafted.draft.id } }),
      ]);
      expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
      const lost = outcomes.find((o) => o.status === "rejected");
      expect(lost?.status === "rejected" && lost.reason).toBeInstanceOf(
        ConflictError,
      );
      const reports = await db
        .select({ id: statusReport.id })
        .from(statusReport)
        .where(eq(statusReport.title, title))
        .all();
      expect(reports).toHaveLength(1);
    } finally {
      await db.delete(statusReport).where(eq(statusReport.title, title));
      await db.delete(draft).where(eq(draft.id, drafted.draft.id));
    }
  });
});

describe("writes on a version that was not read", () => {
  test("an edit or a discard made on an older version is refused", async () => {
    await withTestTransaction(async (tx) => {
      const saved = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: reportInput(),
      });
      if (saved.state !== "draft") throw new Error("expected a draft");
      const read = saved.draft;
      const edited = await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: read.id,
          version: read.version,
          input: { ...read.input, message: "First edit." },
        },
      });
      expect(edited.revision).toBe(read.revision + 1);

      // a second editor, still on what they read before the first edit
      await expect(
        updateDraft({
          ctx: on(draftKeyCtx, tx),
          input: {
            id: read.id,
            version: read.version,
            input: { ...read.input, message: "Lost edit." },
          },
        }),
      ).rejects.toThrow(/edited after you read it/);
      await expect(
        discardDraft({
          ctx: on(draftKeyCtx, tx),
          input: { id: read.id, version: read.version },
        }),
      ).rejects.toThrow(ConflictError);

      // an expiry change is not an edit of the content
      const extended = await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: read.id,
          expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
        },
      });
      expect(extended.version).toBe(edited.version);
    });
  });
});

describe("a draft whose verb is no longer registered", () => {
  test("is still listed, read and discarded, and cannot be published", async () => {
    await withTestTransaction(async (tx) => {
      const saved = await createStatusReport({
        ctx: on(draftKeyCtx, tx),
        input: reportInput(),
      });
      if (saved.state !== "draft") throw new Error("expected a draft");
      await tx
        .update(draft)
        .set({ verb: "statusReport.removed" })
        .where(eq(draft.id, saved.draft.id));

      const listed = await listDrafts({ ctx: on(draftKeyCtx, tx) });
      expect(listed.items.map((d) => d.id)).toContain(saved.draft.id);
      const read = await getDraft({
        ctx: on(draftKeyCtx, tx),
        input: { id: saved.draft.id },
      });
      expect(read.summary).toBeNull();
      // the stored group still decides who may see it
      await expect(
        getDraft({
          ctx: on(otherGroupKeyCtx, tx),
          input: { id: saved.draft.id },
        }),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        publishDraft({ ctx: on(userCtx, tx), input: { id: saved.draft.id } }),
      ).rejects.toThrow(/no longer draftable/);
      const discarded = await discardDraft({
        ctx: on(draftKeyCtx, tx),
        input: { id: saved.draft.id },
      });
      expect(discarded.status).toBe("discarded");
    });
  });
});

describe("what makes a draft stale", () => {
  const draftAnUpdate = async (tx: DB) => {
    const { statusReport: report } = await seedReport(tx);
    const extra = await runAddStatusReportUpdate({
      ctx: on(userCtx, tx),
      input: {
        statusReportId: report.id,
        status: "identified",
        message: "Found it.",
      },
    });
    const saved = await addStatusReportUpdate({
      ctx: on(draftKeyCtx, tx),
      input: {
        statusReportId: report.id,
        status: "monitoring",
        message: "Watching.",
      },
    });
    if (saved.state !== "draft") throw new Error("expected a draft");
    return { report, extra, draftId: saved.draft.id };
  };
  const isStale = async (tx: DB, id: number) =>
    (await getDraft({ ctx: on(userCtx, tx), input: { id } })).stale;

  test("an edit within the same second, which leaves updatedAt as it was", async () => {
    await withTestTransaction(async (tx) => {
      const { report, draftId } = await draftAnUpdate(tx);
      expect(await isStale(tx, draftId)).toBe(false);
      await tx
        .update(statusReport)
        .set({ title: `${TEST_PREFIX}-retitled` })
        .where(eq(statusReport.id, report.id));
      expect(await isStale(tx, draftId)).toBe(true);
      await expect(
        publishDraft({ ctx: on(userCtx, tx), input: { id: draftId } }),
      ).rejects.toThrow(/changed after this draft was saved/);
    });
  });

  test("an update that is not the newest one was deleted", async () => {
    await withTestTransaction(async (tx) => {
      const { report, draftId } = await draftAnUpdate(tx);
      const first = await tx
        .select({ id: statusReportUpdate.id })
        .from(statusReportUpdate)
        .where(eq(statusReportUpdate.statusReportId, report.id))
        .orderBy(statusReportUpdate.id)
        .get();
      if (!first) throw new Error("expected an update");
      await tx
        .delete(statusReportUpdate)
        .where(eq(statusReportUpdate.id, first.id));
      expect(await isStale(tx, draftId)).toBe(true);
    });
  });
});

describe("a draft of a change to a row", () => {
  test("needs the row to exist: a report that is still a draft is edited instead", async () => {
    await withTestTransaction(async (tx) => {
      const report = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (report.state !== "draft") throw new Error("expected a draft");
      await expect(
        addStatusReportUpdate({
          ctx: on(userCtx, tx),
          input: { statusReportId: 0, status: "identified", message: "Found." },
          draft: true,
        }),
      ).rejects.toThrow(NotFoundError);

      const edited = await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: report.draft.id,
          input: {
            ...report.draft.input,
            status: "identified",
            message: "Found.",
          },
        },
      });
      expect(edited.input).toMatchObject({ status: "identified" });
    });
  });
});

describe("expiry", () => {
  test("defaults: 24 hours for a report, the start of the window for a maintenance", async () => {
    await withTestTransaction(async (tx) => {
      const now = Date.now();
      const report = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (report.state !== "draft") throw new Error("expected a draft");
      const day = 24 * 60 * 60 * 1000;
      expect(
        Math.abs(report.draft.expiresAt.getTime() - (now + day)),
      ).toBeLessThan(10_000);

      const from = new Date(now + 2 * 60 * 60 * 1000);
      const window = (start: Date) =>
        createMaintenance({
          ctx: on(userCtx, tx),
          input: {
            title: `${TEST_PREFIX}-maintenance`,
            message: "Database upgrade.",
            from: start,
            to: new Date(start.getTime() + 60 * 60 * 1000),
            pageId,
            pageComponentIds: [],
          },
          draft: true,
        });
      const soon = await window(from);
      // already started: falls back to 24 hours
      const started = await window(new Date(now - 60 * 60 * 1000));
      // far away: capped at 30 days
      const far = await window(new Date(now + 90 * day));
      if (
        soon.state !== "draft" ||
        started.state !== "draft" ||
        far.state !== "draft"
      ) {
        throw new Error("expected drafts");
      }
      expect(
        Math.abs(soon.draft.expiresAt.getTime() - from.getTime()),
      ).toBeLessThan(1000);
      expect(
        Math.abs(started.draft.expiresAt.getTime() - (now + day)),
      ).toBeLessThan(10_000);
      expect(
        Math.abs(far.draft.expiresAt.getTime() - (now + 30 * day)),
      ).toBeLessThan(10_000);
    });
  });

  test("the expiry can be extended, up to 30 days after creation", async () => {
    await withTestTransaction(async (tx) => {
      const drafted = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");
      const day = 24 * 60 * 60 * 1000;
      const extended = await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: drafted.draft.id,
          expiresAt: new Date(Date.now() + 7 * day),
        },
      });
      expect(extended.expiresAt.getTime()).toBeGreaterThan(
        drafted.draft.expiresAt.getTime(),
      );
      await expect(
        updateDraft({
          ctx: on(userCtx, tx),
          input: {
            id: drafted.draft.id,
            expiresAt: new Date(Date.now() + 31 * day),
          },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });
});

describe("the sweep", () => {
  const day = 24 * 60 * 60 * 1000;

  test("discards a draft nobody published in time, after the grace", async () => {
    await withTestTransaction(async (tx) => {
      const parent = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (parent.state !== "draft") throw new Error("expected a draft");
      const kept = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (kept.state !== "draft") throw new Error("expected a draft");
      await updateDraft({
        ctx: on(userCtx, tx),
        input: {
          id: kept.draft.id,
          expiresAt: new Date(Date.now() + 7 * day),
        },
      });

      // expired, and still there to be reopened
      const early = await sweepDrafts({
        db: tx,
        workspaceId: userCtx.workspace.id,
        now: new Date(parent.draft.expiresAt.getTime() + day),
      });
      expect(early.expired).toBe(0);

      // a week after its 24 hours ended; the extended one expired a day ago
      const swept = await sweepDrafts({
        db: tx,
        workspaceId: userCtx.workspace.id,
        now: new Date(parent.draft.expiresAt.getTime() + 7 * day + 1000),
      });
      expect(swept.expired).toBeGreaterThanOrEqual(1);

      const rows = await tx
        .select({ id: draft.id, status: draft.status })
        .from(draft)
        .where(inArray(draft.id, [parent.draft.id, kept.draft.id]))
        .all();
      const status = new Map(rows.map((r) => [r.id, r.status]));
      expect(status.get(parent.draft.id)).toBe("discarded");
      expect(status.get(kept.draft.id)).toBe("pending");

      const audited = await tx
        .select({ actorType: auditLog.actorType })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.entityType, "draft"),
            eq(auditLog.entityId, String(parent.draft.id)),
            eq(auditLog.action, "draft.update"),
          ),
        )
        .all();
      expect(audited.map((row) => row.actorType)).toContain("system");
    });
  });

  test("deletes a settled draft after its retention", async () => {
    await withTestTransaction(async (tx) => {
      const parent = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (parent.state !== "draft") throw new Error("expected a draft");
      await discardDraft({
        ctx: on(userCtx, tx),
        input: { id: parent.draft.id },
      });
      const ids = [parent.draft.id];
      const left = async () =>
        (
          await tx
            .select({ id: draft.id })
            .from(draft)
            .where(inArray(draft.id, ids))
            .all()
        ).map((row) => row.id);

      // inside the retention: nothing goes
      await sweepDrafts({ db: tx, workspaceId: userCtx.workspace.id });
      expect(await left()).toEqual(ids);

      const swept = await sweepDrafts({
        db: tx,
        workspaceId: userCtx.workspace.id,
        now: new Date(Date.now() + 31 * day),
      });
      expect(swept.deleted).toBeGreaterThanOrEqual(1);
      expect(await left()).toEqual([]);

      const deletes = await tx
        .select({ entityId: auditLog.entityId })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, "draft.delete"),
            inArray(auditLog.entityId, ids.map(String)),
          ),
        )
        .all();
      expect(deletes.map((row) => Number(row.entityId)).sort()).toEqual(
        [...ids].sort(),
      );
      const events = await tx
        .select({ data: event.data })
        .from(event)
        .where(eq(event.type, "draft.deleted"))
        .all();
      expect(
        events.filter((row) =>
          JSON.stringify(row.data).includes(`"${ids[0]}"`),
        ),
      ).toHaveLength(1);
    });
  });
});

describe("what a draft records", () => {
  test("an input the verb would reject is refused when saved and when edited", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        createStatusReport({
          ctx: on(userCtx, tx),
          input: { ...reportInput(), title: "" },
          draft: true,
        }),
      ).rejects.toThrow(ValidationError);
      const drafted = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");
      await expect(
        updateDraft({
          ctx: on(userCtx, tx),
          input: { id: drafted.draft.id, input: { title: "" } },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("a stored input the verb no longer accepts is a conflict, and nothing is written", async () => {
    await withTestTransaction(async (tx) => {
      const drafted = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");
      // the page the draft names is gone by the time it is published
      await tx
        .update(draft)
        .set({ input: { ...drafted.draft.input, pageId: 2_000_000_000 } })
        .where(eq(draft.id, drafted.draft.id));
      const before = await publicState(tx);
      await expect(
        publishDraft({ ctx: on(userCtx, tx), input: { id: drafted.draft.id } }),
      ).rejects.toThrow(/can no longer be published as saved/);
      expect(await publicState(tx)).toEqual(before);
    });
  });

  test("save, publish and discard each record a draft event", async () => {
    await withTestTransaction(async (tx) => {
      const first = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      const second = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      if (first.state !== "draft" || second.state !== "draft") {
        throw new Error("expected drafts");
      }
      await publishDraft({
        ctx: on(userCtx, tx),
        input: { id: first.draft.id },
      });
      await discardDraft({
        ctx: on(userCtx, tx),
        input: { id: second.draft.id },
      });
      const events = await tx
        .select({ type: event.type, data: event.data })
        .from(event)
        .where(
          and(
            eq(event.workspaceId, userCtx.workspace.id),
            like(event.type, "draft.%"),
          ),
        )
        .orderBy(event.id)
        .all();
      // another test in this file commits drafts of its own
      const mine = [String(first.draft.id), String(second.draft.id)];
      expect(
        events.filter((e) =>
          mine.includes((e.data as { draft: string }).draft),
        ),
      ).toEqual([
        { type: "draft.created", data: { draft: String(first.draft.id) } },
        { type: "draft.created", data: { draft: String(second.draft.id) } },
        { type: "draft.updated", data: { draft: String(first.draft.id) } },
        { type: "draft.updated", data: { draft: String(second.draft.id) } },
      ]);

      // a published draft is closed: no edit, no discard, no second publish
      for (const attempt of [
        () =>
          updateDraft({
            ctx: on(userCtx, tx),
            input: { id: first.draft.id, input: reportInput() },
          }),
        () =>
          discardDraft({ ctx: on(userCtx, tx), input: { id: first.draft.id } }),
        () =>
          publishDraft({ ctx: on(userCtx, tx), input: { id: first.draft.id } }),
      ]) {
        await expect(attempt()).rejects.toThrow(ConflictError);
      }
    });
  });

  test("drafts are listed on the row they act on", async () => {
    await withTestTransaction(async (tx) => {
      const { statusReport: report } = await seedReport(tx);
      await addStatusReportUpdate({
        ctx: on(userCtx, tx),
        input: {
          statusReportId: report.id,
          status: "identified",
          message: "a",
        },
        draft: true,
      });
      await addStatusReportUpdate({
        ctx: on(userCtx, tx),
        input: {
          statusReportId: report.id,
          status: "monitoring",
          message: "b",
        },
        draft: true,
      });
      await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(),
        draft: true,
      });
      const { items: onReport, totalSize } = await listDrafts({
        ctx: on(userCtx, tx),
        input: {
          statuses: ["pending"],
          subjectType: "status_report",
          subjectId: report.id,
          limit: 50,
          offset: 0,
        },
      });
      expect(onReport).toHaveLength(2);
      expect(totalSize).toBe(2);
      expect(onReport[0]?.createdByUser?.id).toBe(
        userCtx.actor.type === "user" ? userCtx.actor.userId : -1,
      );

      // publishing one makes the other stale
      const [newer, older] = onReport;
      if (!newer || !older) throw new Error("expected two drafts");
      await publishDraft({ ctx: on(userCtx, tx), input: { id: older.id } });
      await touchSubject(tx, newer);
      await expect(
        publishDraft({ ctx: on(userCtx, tx), input: { id: newer.id } }),
      ).rejects.toThrow(/changed after this draft was saved/);
    });
  });
});
