import { and, eq } from "@openstatus/db";
import {
  type EnvironmentVariable,
  environmentVariable,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { NotFoundError } from "../errors";
import { getEnvironmentVariableByKey } from "./internal";
import { UpdateEnvironmentVariableInput } from "./schemas";

/** Replaces an existing variable's value; the key never changes. */
export async function updateEnvironmentVariable(args: {
  ctx: ServiceContext;
  input: UpdateEnvironmentVariableInput;
}): Promise<EnvironmentVariable> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateEnvironmentVariableInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getEnvironmentVariableByKey(
      tx,
      ctx.workspace.id,
      input.key,
    );
    if (!existing) throw new NotFoundError("environment_variable", input.key);
    if (existing.value === input.value) return existing;

    const updated = await tx
      .update(environmentVariable)
      .set({
        value: input.value,
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(environmentVariable.id, existing.id),
          eq(environmentVariable.workspaceId, ctx.workspace.id),
        ),
      )
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "environment_variable.update",
      entityType: "environment_variable",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
