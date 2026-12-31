import { requireGroupScope, requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError } from "../errors";
import {
  type DraftView,
  discardRow,
  getDraftInWorkspace,
  getRegistration,
  toDraftView,
} from "./internal";
import { DiscardDraftInput } from "./schemas";

/**
 * Discard a pending draft. Nothing public ever existed, so there is nothing
 * to undo.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- audited through emitDraftChanged, which writes the audit row and the event of every draft row it changes
export async function discardDraft(args: {
  ctx: ServiceContext;
  input: DiscardDraftInput;
}): Promise<DraftView> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const input = DiscardDraftInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const row = await getDraftInWorkspace(tx, ctx.workspace.id, input.id);
    requireGroupScope(ctx, getRegistration(row.verb).group, "draft");
    if (row.status !== "pending") {
      throw new ConflictError(`Draft ${row.id} is already ${row.status}.`);
    }
    const discarded = await discardRow(tx, ctx, row, actorUserId);
    return toDraftView(discarded);
  });
}
