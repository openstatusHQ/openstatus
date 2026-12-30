import { and, desc, eq } from "@openstatus/db";
import {
  type EscalationRunStatus,
  escalationRun,
} from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import { listEscalationRunsInputSchema } from "./schemas";

export async function listEscalationRuns(args: {
  ctx: ServiceContext;
  input?: { pathId?: number; status?: EscalationRunStatus; limit?: number };
}): Promise<EscalationRun[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");

  const parsed = listEscalationRunsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const conditions = [eq(escalationRun.workspaceId, ctx.workspace.id)];
  if (parsed?.pathId !== undefined) {
    conditions.push(eq(escalationRun.pathId, parsed.pathId));
  }
  if (parsed?.status !== undefined) {
    conditions.push(eq(escalationRun.status, parsed.status));
  }

  return db
    .select()
    .from(escalationRun)
    .where(and(...conditions))
    .orderBy(desc(escalationRun.id))
    .limit(parsed?.limit ?? 50)
    .all();
}
