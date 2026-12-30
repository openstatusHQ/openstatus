import { and, eq } from "@openstatus/db";
import { environmentVariable } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { NotFoundError } from "../errors";
import { getEnvironmentVariableByKey } from "./internal";
import { DeleteEnvironmentVariableInput } from "./schemas";

/** Allowed while monitors still reference the key: they then send `{{KEY}}` as written. */
export async function deleteEnvironmentVariable(args: {
  ctx: ServiceContext;
  input: DeleteEnvironmentVariableInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = DeleteEnvironmentVariableInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getEnvironmentVariableByKey(
      tx,
      ctx.workspace.id,
      input.key,
    );
    if (!existing) throw new NotFoundError("environment_variable", input.key);
    await tx
      .delete(environmentVariable)
      .where(
        and(
          eq(environmentVariable.id, existing.id),
          eq(environmentVariable.workspaceId, ctx.workspace.id),
        ),
      );
    await emitAudit(tx, ctx, {
      action: "environment_variable.delete",
      entityType: "environment_variable",
      entityId: existing.id,
      before: existing,
    });
  });
}
