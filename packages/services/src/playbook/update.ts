import { and, eq } from "@openstatus/db";
import { type Playbook, playbook } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { NotFoundError } from "../errors";
import { getPlaybookBySlug, storedVariables } from "./internal";
import { UpdatePlaybookInput } from "./schemas";

/** Replaces an existing playbook's text and variables. */
export async function updatePlaybook(args: {
  ctx: ServiceContext;
  input: UpdatePlaybookInput;
}): Promise<Playbook> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = UpdatePlaybookInput.parse(args.input);
  const variables = storedVariables(input.content, input.variables);

  return withTransaction(ctx, async (tx) => {
    const existing = await getPlaybookBySlug(tx, ctx.workspace.id, input.slug);
    if (!existing) throw new NotFoundError("playbook", input.slug);

    const title = input.title ?? existing.title;
    const description = input.description ?? existing.description;
    if (
      existing.title === title &&
      existing.description === description &&
      existing.content === input.content &&
      JSON.stringify(existing.variables) === JSON.stringify(variables)
    ) {
      return existing;
    }

    const updated = await tx
      .update(playbook)
      .set({
        title,
        description,
        content: input.content,
        variables,
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(playbook.id, existing.id),
          eq(playbook.workspaceId, ctx.workspace.id),
        ),
      )
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "playbook.update",
      entityType: "playbook",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
