import { eq } from "@openstatus/db";
import { draft } from "@openstatus/db/src/schema";

import { requireGroupScope, requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, ForbiddenError } from "../errors";
import {
  type DraftView,
  assertExpiresAt,
  emitDraftChanged,
  getDraftInWorkspace,
  getRegistration,
  assertVersion,
  loadSubjectFingerprint,
  parseInput,
  toDraftView,
  toStoredInput,
} from "./internal";
import { UpdateDraftInput } from "./schemas";

/**
 * Edit a pending draft: replace its stored input, set or extend its expiry.
 * The stale check starts over only with `subjectReviewed`: an edit alone does
 * not say the editor saw the row as it is now.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- audited through emitDraftChanged, which writes the audit row and the event of every draft row it changes
export async function updateDraft(args: {
  ctx: ServiceContext;
  input: UpdateDraftInput;
}): Promise<DraftView> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = UpdateDraftInput.parse(args.input);
  // The person who publishes relies on the stale check; a model does not clear it.
  if (input.subjectReviewed && ctx.via === "agent") {
    throw new ForbiddenError(
      "An agent turn cannot confirm that a draft still fits a changed row. A person does, in the dashboard.",
    );
  }
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const row = await getDraftInWorkspace(tx, ctx.workspace.id, input.id);
    const registration = getRegistration(row.verb);
    requireGroupScope(ctx, registration.group, "draft");
    // clearing the stale check is half of publishing: it takes the same scope
    if (input.subjectReviewed) {
      requireGroupScope(ctx, registration.group, "write");
    }
    if (row.status !== "pending") {
      throw new ConflictError(`Draft ${row.id} is already ${row.status}.`);
    }
    assertVersion(row, input.version);

    const now = new Date();
    const values: Partial<typeof draft.$inferInsert> = {
      updatedAt: now,
      updatedBy: actorUserId,
    };

    const { subject } = registration;
    if (input.input !== undefined) {
      // The subject is fixed when the draft is saved; an edit cannot move it.
      const candidate =
        subject !== null
          ? { ...input.input, [subject.field]: row.subjectId }
          : input.input;
      const stored = toStoredInput(candidate);
      parseInput(registration, stored);
      values.input = stored;
      values.revision = row.revision + 1;
    }
    if (subject !== null && row.subjectId !== null) {
      const fingerprint = await loadSubjectFingerprint(
        tx,
        ctx.workspace.id,
        subject.type,
        row.subjectId,
      );
      if (fingerprint === null) {
        throw new ConflictError(
          `The ${subject.type.replace("_", " ")} this draft acts on was deleted. Discard the draft.`,
        );
      }
      if (input.subjectReviewed) values.subjectFingerprint = fingerprint;
    }
    if (input.expiresAt !== undefined) {
      assertExpiresAt(input.expiresAt, row.createdAt, now);
      values.expiresAt = input.expiresAt;
    }

    const updated = await tx
      .update(draft)
      .set(values)
      .where(eq(draft.id, row.id))
      .returning()
      .get();
    await emitDraftChanged(tx, ctx, row, updated);
    return toDraftView(updated, now);
  });
}
