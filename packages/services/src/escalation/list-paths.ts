import { and, asc, eq, isNull } from "@openstatus/db";
import { escalationPath } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import { listEscalationPathsInputSchema } from "./schemas";

export async function listEscalationPaths(args: {
  ctx: ServiceContext;
  input?: { enabled?: boolean };
}): Promise<EscalationPath[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = listEscalationPathsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const conditions = [
    eq(escalationPath.workspaceId, ctx.workspace.id),
    isNull(escalationPath.deletedAt),
  ];
  if (parsed?.enabled !== undefined) {
    conditions.push(eq(escalationPath.enabled, parsed.enabled));
  }

  return db
    .select()
    .from(escalationPath)
    .where(and(...conditions))
    .orderBy(asc(escalationPath.id))
    .all();
}
