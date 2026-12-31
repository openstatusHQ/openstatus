import { db, eq } from "@openstatus/db";
import { auditLog, draft, statusReport } from "@openstatus/db/src/schema";
import {
  createPage,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

let workspaceId: number;
let pageId: number;
let api: ReturnType<typeof edgeRouter.createCaller>;

beforeAll(async () => {
  const fixture = await createTestWorkspace({ plan: "team" });
  workspaceId = fixture.workspace.id;
  pageId = (await createPage(workspaceId)).id;
  api = edgeRouter.createCaller(
    createInnerTRPCContext({
      req: undefined,
      session: { user: { id: String(fixture.user.id) } },
      workspace: fixture.workspace,
    }),
  );
});

afterAll(async () => {
  // everything here is keyed on the workspace this suite created
  await db.delete(draft).where(eq(draft.workspaceId, workspaceId));
  await db
    .delete(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId));
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId));
});

const reports = () =>
  db
    .select({ id: statusReport.id })
    .from(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId))
    .all();

const reportInput = (title: string) => ({
  title,
  status: "investigating" as const,
  pageId,
  pageComponents: [],
  date: new Date(),
  message: "We are looking into it.",
});

test("'Save as draft' stores the report; publishing it creates the report", async () => {
  const saved = await api.statusReport.create({
    ...reportInput("trpc-draft-saved"),
    draft: true,
  });
  if (saved.state !== "draft") throw new Error("expected a draft");
  expect(saved.draft.verb).toBe("statusReport.create");
  expect(saved.draft.draftedBy).toBe("user");
  expect(await reports()).toEqual([]);

  expect(await api.draft.pendingCount()).toBe(1);
  const listed = await api.draft.list({});
  expect(listed.items.map((d) => d.id)).toContain(saved.draft.id);

  // the reviewer edits the text before publishing
  const detail = await api.draft.get({ id: saved.draft.id });
  await api.draft.update({
    id: saved.draft.id,
    input: { ...(detail.input as object), title: "trpc-draft-edited" },
  });

  const published = await api.draft.publish({ id: saved.draft.id });
  expect(published.draft.status).toBe("published");
  expect(published.draft.resultType).toBe("status_report");
  const rows = await db
    .select({ id: statusReport.id, title: statusReport.title })
    .from(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId))
    .all();
  expect(rows).toEqual([
    { id: published.draft.resultId, title: "trpc-draft-edited" },
  ]);
  expect(await api.draft.pendingCount()).toBe(0);
  await expect(api.draft.publish({ id: saved.draft.id })).rejects.toThrow();
});

test("a discarded draft is never published", async () => {
  const before = (await reports()).length;
  const saved = await api.statusReport.create({
    ...reportInput("trpc-draft-discarded"),
    draft: true,
  });
  if (saved.state !== "draft") throw new Error("expected a draft");
  await api.draft.discard({ id: saved.draft.id });
  await expect(api.draft.publish({ id: saved.draft.id })).rejects.toThrow();
  expect(await reports()).toHaveLength(before);

  // without the flag, a member's call publishes as before
  const direct = await api.statusReport.create(reportInput("trpc-direct"));
  expect(direct.state).toBe("published");
  expect(await reports()).toHaveLength(before + 1);
});
