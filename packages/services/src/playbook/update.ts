import { and, eq } from "@openstatus/db";
import { type Playbook, playbook } from "@openstatus/db/src/schema";
import {
  isBuiltinPlaybookSlug,
  playbookDefaultDescription,
  playbookDefaultTitle,
} from "@openstatus/db/src/schema/playbooks/constants";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { NotFoundError } from "../errors";
import { getPlaybookByRef, insertPlaybook, storedVariables } from "./internal";
import { UpdatePlaybookInput } from "./schemas";

/** Replaces a playbook's text and variables, addressed by slug or id. A built-in slug is created on its first write. */
export async function updatePlaybook(args: {
  ctx: ServiceContext;
  input: UpdatePlaybookInput;
}): Promise<Playbook> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = UpdatePlaybookInput.parse(args.input);
  const variables = storedVariables(input.content, input.variables);

  return withTransaction(ctx, async (tx) => {
    const existing = await getPlaybookByRef(tx, ctx.workspace.id, input);
    if (!existing) {
      const { slug } = input;
      if (slug === undefined || !isBuiltinPlaybookSlug(slug)) {
        throw new NotFoundError("playbook", input.id ?? slug);
      }
      // the defaults are stored, so a later change to them never reaches the row
      const created = await insertPlaybook(tx, ctx, {
        slug,
        title: input.title ?? playbookDefaultTitle(slug),
        description: input.description ?? playbookDefaultDescription(slug),
        content: input.content,
        variables,
      });
      await emitAudit(tx, ctx, {
        action: "playbook.create",
        entityType: "playbook",
        entityId: created.id,
        after: created,
      });
      return created;
    }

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
