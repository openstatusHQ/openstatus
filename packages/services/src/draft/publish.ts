import { and, eq } from "@openstatus/db";
import { type Draft, draft } from "@openstatus/db/src/schema";

import { requireGroupScope, requireScope } from "../auth";
import {
  type DB,
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, ForbiddenError, ServiceError } from "../errors";
import {
  type DraftView,
  draftVersionOf,
  emitDraftChanged,
  getDraftInWorkspace,
  getRegistration,
  isExpired,
  loadSubjectVersion,
  toDraftView,
} from "./internal";
import { PublishDraftInput } from "./schemas";

export type PublishDraftResult = {
  draft: DraftView;
  /** What the verb returned, as a direct call would have. */
  result: unknown;
  /** Whether subscribers were notified of it. */
  notified: boolean;
};

/**
 * Runs the verb a draft holds, as the publisher, and marks the draft published
 * on the same transaction. Needs the group's `write`; an agent turn never publishes.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- audited through emitDraftChanged, which writes the audit row and the event of every draft row it changes
export async function publishDraft(args: {
  ctx: ServiceContext;
  input: PublishDraftInput;
}): Promise<PublishDraftResult> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = PublishDraftInput.parse(args.input);
  if (ctx.via === "agent") {
    throw new ForbiddenError(
      "An agent turn cannot publish a draft. A person publishes it.",
    );
  }

  return withTransaction(ctx, async (tx) => {
    const row = await getDraftInWorkspace(tx, ctx.workspace.id, input.id);
    // In the transaction: an edit that lands after the publisher's screen was
    // drawn is refused here, whatever the surface checked before.
    if (input.version !== undefined && input.version !== draftVersionOf(row)) {
      throw new ConflictError(
        `Draft ${row.id} was edited after you opened it. Review it again before publishing.`,
      );
    }
    return publishOne(tx, ctx, row, input.notify);
  });
}

async function publishOne(
  tx: DB,
  ctx: ServiceContext,
  row: Draft,
  /** The publisher's notify choice; undefined keeps the drafter's suggestion. */
  notifyChoice: boolean | undefined,
): Promise<PublishDraftResult> {
  const registration = getRegistration(row.verb);
  requireGroupScope(ctx, registration.group, "write");

  const now = new Date();
  if (row.status !== "pending") {
    throw new ConflictError(`Draft ${row.id} is already ${row.status}.`);
  }
  if (isExpired(row, now)) {
    throw new ConflictError(
      `Draft ${row.id} expired at ${row.expiresAt.toISOString()}. Extend it before publishing.`,
    );
  }

  let stored: Record<string, unknown> = row.input;
  const { subject } = registration;
  if (subject !== null) {
    const subjectId = row.subjectId;
    if (subjectId === null) {
      throw new ConflictError(`Draft ${row.id} has no row to act on.`);
    }
    const version = await loadSubjectVersion(
      tx,
      ctx.workspace.id,
      subject.type,
      subjectId,
    );
    if (version === null) {
      throw new ConflictError(
        `The ${subject.type.replace("_", " ")} this draft acts on was deleted.`,
      );
    }
    // Inequality: an older `updatedAt` is as much a change as a newer one.
    if (
      row.subjectUpdatedAt !== null &&
      row.subjectUpdatedAt.getTime() !== version.getTime()
    ) {
      throw new ConflictError(
        `The ${subject.type.replace("_", " ")} changed after this draft was saved. Review the draft and confirm it still fits.`,
      );
    }
    stored = { ...stored, [subject.field]: subjectId };
  }
  if (notifyChoice !== undefined && registration.notify) {
    stored = { ...stored, notify: notifyChoice };
  }

  const parsed = registration.schema.safeParse(stored);
  if (!parsed.success) {
    throw new ConflictError(
      `The draft's input is no longer valid: ${parsed.error.message}`,
    );
  }

  // Claim the row before the verb runs: of two publishes of one draft, the
  // second finds nothing pending and stops here.
  const claimed = await tx
    .update(draft)
    .set({ updatedAt: now })
    .where(and(eq(draft.id, row.id), eq(draft.status, "pending")))
    .returning({ id: draft.id })
    .get();
  if (!claimed) {
    throw new ConflictError(`Draft ${row.id} is no longer pending.`);
  }

  let result: unknown;
  let notified = false;
  // The verb runs as the publisher, never as the agent turn that drafted it.
  const runCtx = { ...ctx, db: tx, via: undefined, draftId: row.id };
  try {
    result = await registration.run({ ctx: runCtx, input: stored });
  } catch (error) {
    if (error instanceof ForbiddenError) throw error;
    if (error instanceof ServiceError) {
      throw new ConflictError(
        `The draft can no longer be published as saved: ${error.message}`,
      );
    }
    throw error;
  }

  if (registration.notify && stored.notify === true) {
    // As on a direct call: what was published stays published when the
    // fan-out cannot be queued, and `notified` says so.
    try {
      notified = await registration.notify({ ctx: runCtx, output: result });
    } catch (error) {
      console.warn(`notify failed after publishing draft ${row.id}`, error);
    }
  }

  const created = registration.result
    ? { type: registration.result.type, id: registration.result.id(result) }
    : undefined;
  const actorUserId = tryGetActorUserId(ctx.actor);
  const published = await tx
    .update(draft)
    .set({
      status: "published",
      publishedBy: actorUserId,
      publishedAt: now,
      updatedBy: actorUserId,
      updatedAt: now,
      resultType: created?.type ?? null,
      resultId: created?.id ?? null,
      // What was published, the publisher's notify choice included.
      input: stored,
    })
    .where(eq(draft.id, row.id))
    .returning()
    .get();
  await emitDraftChanged(tx, ctx, row, published);

  return { draft: toDraftView(published, now), result, notified };
}
