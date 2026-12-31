import { eq } from "@openstatus/db";
import { draft } from "@openstatus/db/src/schema";

import { requireGroupScope, requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError } from "../errors";
import {
  type DraftView,
  assertExpiresAt,
  emitDraftChanged,
  getDraftInWorkspace,
  getRegistration,
  loadSubjectVersion,
  parseInput,
  toDraftView,
  toStoredInput,
} from "./internal";
import { UpdateDraftInput } from "./schemas";

/**
 * Edit a pending draft: replace its stored input, set or extend its expiry.
 * Saving an edit means the editor has seen the subject as it is now, so the
 * stale check starts over. The audit log keeps every version of the input.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- audited through emitDraftChanged, which writes the audit row and the event of every draft row it changes
export async function updateDraft(args: {
  ctx: ServiceContext;
  input: UpdateDraftInput;
}): Promise<DraftView> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = UpdateDraftInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const row = await getDraftInWorkspace(tx, ctx.workspace.id, input.id);
    const registration = getRegistration(row.verb);
    requireGroupScope(ctx, registration.group, "draft");
    if (row.status !== "pending") {
      throw new ConflictError(`Draft ${row.id} is already ${row.status}.`);
    }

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
    }
    if (subject !== null && row.subjectId !== null) {
      const version = await loadSubjectVersion(
        tx,
        ctx.workspace.id,
        subject.type,
        row.subjectId,
      );
      if (version === null) {
        throw new ConflictError(
          `The ${subject.type.replace("_", " ")} this draft acts on was deleted. Discard the draft.`,
        );
      }
      values.subjectUpdatedAt = version;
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
