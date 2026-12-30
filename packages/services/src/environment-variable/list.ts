import { asc, eq } from "@openstatus/db";
import {
  type EnvironmentVariable,
  environmentVariable,
} from "@openstatus/db/src/schema";

import { type AttributedUserDetail, loadAttributedUsers } from "../attribution";
import { requireScope } from "../auth";
import { getReadDb, type ServiceContext } from "../context";
import { getEnvironmentVariableByKey } from "./internal";
import { GetEnvironmentVariableInput } from "./schemas";

export type EnvironmentVariableWithUser = EnvironmentVariable & {
  createdByUser: AttributedUserDetail | null;
  updatedByUser: AttributedUserDetail | null;
};

function withUsers(
  row: EnvironmentVariable,
  users: Map<number, AttributedUserDetail>,
): EnvironmentVariableWithUser {
  return {
    ...row,
    createdByUser:
      row.createdBy != null ? (users.get(row.createdBy) ?? null) : null,
    updatedByUser:
      row.updatedBy != null ? (users.get(row.updatedBy) ?? null) : null,
  };
}

/** The workspace's variables with their values, by key. */
export async function listEnvironmentVariables(args: {
  ctx: ServiceContext;
}): Promise<EnvironmentVariableWithUser[]> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const db = getReadDb(ctx);

  const rows = await db
    .select()
    .from(environmentVariable)
    .where(eq(environmentVariable.workspaceId, ctx.workspace.id))
    .orderBy(asc(environmentVariable.key))
    .all();
  const users = await loadAttributedUsers(
    db,
    rows.flatMap((r) => [r.createdBy, r.updatedBy]),
  );
  return rows.map((r) => withUsers(r, users));
}

/** `null` when the workspace has no variable of that key. */
export async function getEnvironmentVariable(args: {
  ctx: ServiceContext;
  input: GetEnvironmentVariableInput;
}): Promise<EnvironmentVariableWithUser | null> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = GetEnvironmentVariableInput.parse(args.input);
  const db = getReadDb(ctx);

  const row = await getEnvironmentVariableByKey(
    db,
    ctx.workspace.id,
    input.key,
  );
  if (!row) return null;
  const users = await loadAttributedUsers(db, [row.createdBy, row.updatedBy]);
  return withUsers(row, users);
}
