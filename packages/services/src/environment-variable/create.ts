import type { EnvironmentVariable } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ConflictError } from "../errors";
import { assertWithinLimit } from "../limits";
import {
  getEnvironmentVariableByKey,
  insertEnvironmentVariable,
} from "./internal";
import { CreateEnvironmentVariableInput } from "./schemas";

/** Creates the variable of a key; a taken key is refused. */
export async function createEnvironmentVariable(args: {
  ctx: ServiceContext;
  input: CreateEnvironmentVariableInput;
}): Promise<EnvironmentVariable> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = CreateEnvironmentVariableInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    if (await getEnvironmentVariableByKey(tx, ctx.workspace.id, input.key)) {
      throw new ConflictError(
        `An environment variable ${input.key} already exists.`,
      );
    }
    await assertWithinLimit({
      tx,
      workspaceId: ctx.workspace.id,
      limit: "environment-variables",
    });
    const created = await insertEnvironmentVariable(tx, ctx, {
      key: input.key,
      value: input.value,
    });
    await emitAudit(tx, ctx, {
      action: "environment_variable.create",
      entityType: "environment_variable",
      entityId: created.id,
      after: created,
    });
    return created;
  });
}
