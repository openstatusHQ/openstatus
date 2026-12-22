import { count, eq } from "@openstatus/db";
import {
  type EnvironmentVariable,
  environmentVariable,
} from "@openstatus/db/src/schema";
import { ENVIRONMENT_VARIABLE_MAX } from "@openstatus/db/src/schema/environment_variables/constants";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ConflictError, LimitExceededError } from "../errors";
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
    const row = await tx
      .select({ count: count() })
      .from(environmentVariable)
      .where(eq(environmentVariable.workspaceId, ctx.workspace.id))
      .get();
    const current = row?.count ?? 0;
    if (current >= ENVIRONMENT_VARIABLE_MAX) {
      throw new LimitExceededError(
        "environment-variables",
        ENVIRONMENT_VARIABLE_MAX,
        current,
      );
    }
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
