import { and, desc, eq, inArray, sql } from "@openstatus/db";
import { draft, user } from "@openstatus/db/src/schema";

import { type AttributedUser, toAttributedUser } from "../attribution";
import { holdsScope, requireGroupScope, requireScope } from "../auth";
import { type DB, type ServiceContext, getReadDb } from "../context";
import { listDraftables } from "./define";
import {
  type DraftView,
  getDraftInWorkspace,
  getRegistration,
  loadSubjectVersion,
  toDraftView,
} from "./internal";
import { GetDraftInput, ListDraftsInput } from "./schemas";

export type DraftWithRelations = DraftView & {
  createdByUser: AttributedUser | null;
  publishedByUser: AttributedUser | null;
};

async function withUsers(
  db: DB,
  views: DraftView[],
): Promise<DraftWithRelations[]> {
  const ids = [
    ...new Set(
      views
        .flatMap((v) => [v.createdBy, v.publishedBy])
        .filter((id): id is number => id !== null),
    ),
  ];
  const rows =
    ids.length > 0
      ? await db.select().from(user).where(inArray(user.id, ids)).all()
      : [];
  const byId = new Map(rows.map((row) => [row.id, toAttributedUser(row)]));
  return views.map((view) => ({
    ...view,
    createdByUser: view.createdBy ? (byId.get(view.createdBy) ?? null) : null,
    publishedByUser: view.publishedBy
      ? (byId.get(view.publishedBy) ?? null)
      : null,
  }));
}

export type ListDraftsResult = {
  items: DraftWithRelations[];
  totalSize: number;
};

/**
 * The workspace's drafts, newest first. A credential sees the drafts of the
 * groups it holds `draft` on: a draft's scope is its verb's group, and a
 * draft is unpublished text, which `read` does not cover.
 */
export async function listDrafts(args: {
  ctx: ServiceContext;
  input?: ListDraftsInput;
}): Promise<ListDraftsResult> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = ListDraftsInput.parse(args.input ?? {});
  const db = getReadDb(ctx);

  const readable = listDraftables()
    .filter((registration) => holdsScope(ctx, `${registration.group}:draft`))
    .map((registration) => registration.verb);
  if (readable.length === 0 || input.statuses.length === 0) {
    return { items: [], totalSize: 0 };
  }

  const where = and(
    eq(draft.workspaceId, ctx.workspace.id),
    inArray(draft.verb, readable),
    inArray(draft.status, input.statuses),
    input.subjectType !== undefined
      ? eq(draft.subjectType, input.subjectType)
      : undefined,
    input.subjectId !== undefined
      ? eq(draft.subjectId, input.subjectId)
      : undefined,
  );
  const rows = await db
    .select()
    .from(draft)
    .where(where)
    .orderBy(desc(draft.createdAt), desc(draft.id))
    .limit(input.limit)
    .offset(input.offset)
    .all();
  // A short page is the last page, so the count is only needed for a full one.
  let totalSize = input.offset + rows.length;
  if (rows.length === input.limit || (rows.length === 0 && input.offset > 0)) {
    const counted = await db
      .select({ count: sql<number>`count(*)` })
      .from(draft)
      .where(where)
      .get();
    totalSize = counted?.count ?? totalSize;
  }

  const now = new Date();
  return {
    items: await withUsers(
      db,
      rows.map((row) => toDraftView(row, now)),
    ),
    totalSize,
  };
}

export type DraftDetail = DraftWithRelations & {
  /**
   * Pending, and the row it acts on changed (or was deleted) after the draft
   * was saved: publishing is refused until a reviewer confirms it still fits.
   */
  stale: boolean;
};

export async function getDraft(args: {
  ctx: ServiceContext;
  input: GetDraftInput;
}): Promise<DraftDetail> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = GetDraftInput.parse(args.input);
  const db = getReadDb(ctx);

  const row = await getDraftInWorkspace(db, ctx.workspace.id, input.id);
  requireGroupScope(ctx, getRegistration(row.verb).group, "draft");

  let stale = false;
  const { subject } = getRegistration(row.verb);
  if (
    row.status === "pending" &&
    subject !== null &&
    row.subjectId !== null &&
    row.subjectUpdatedAt !== null
  ) {
    const version = await loadSubjectVersion(
      db,
      ctx.workspace.id,
      subject.type,
      row.subjectId,
    );
    stale =
      version === null || version.getTime() !== row.subjectUpdatedAt.getTime();
  }

  const now = new Date();
  const [self] = await withUsers(db, [toDraftView(row, now)]);
  if (!self) throw new Error("unreachable: the draft was just read");
  return { ...self, stale };
}
