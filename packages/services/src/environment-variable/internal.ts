import { and, eq } from "@openstatus/db";
import {
  type EnvironmentVariable,
  environmentVariable,
} from "@openstatus/db/src/schema";

import { type DB, type ServiceContext, tryGetActorUserId } from "../context";
import { ConflictError } from "../errors";

export async function getEnvironmentVariableByKey(
  db: DB,
  workspaceId: number,
  key: string,
): Promise<EnvironmentVariable | undefined> {
  return db
    .select()
    .from(environmentVariable)
    .where(
      and(
        eq(environmentVariable.workspaceId, workspaceId),
        eq(environmentVariable.key, key),
      ),
    )
    .get();
}

/** The caller audits the returned row as `environment_variable.create`. */
export async function insertEnvironmentVariable(
  tx: DB,
  ctx: ServiceContext,
  values: Pick<EnvironmentVariable, "key" | "value">,
): Promise<EnvironmentVariable> {
  const actorUserId = tryGetActorUserId(ctx.actor);
  // a concurrent first write of the key loses on the unique index
  const created = await tx
    .insert(environmentVariable)
    .values({
      ...values,
      workspaceId: ctx.workspace.id,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    })
    .onConflictDoNothing({
      target: [environmentVariable.workspaceId, environmentVariable.key],
    })
    .returning()
    .get();
  if (!created) {
    throw new ConflictError(
      `An environment variable ${values.key} already exists.`,
    );
  }
  return created;
}
