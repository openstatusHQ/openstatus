import { and, desc, eq, inArray, sql } from "@openstatus/db";
import { escalationRun, escalationRunEvent } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import {
  type ListEscalationRunsInput,
  listEscalationRunsInputSchema,
} from "./schemas";

export async function listEscalationRuns(args: {
  ctx: ServiceContext;
  input?: ListEscalationRunsInput;
}): Promise<{
  data: EscalationRun[];
  totalSize: number;
}> {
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
  if (parsed?.pagedUserId !== undefined) {
    const runsPagedToUser = db
      .select({ runId: escalationRunEvent.runId })
      .from(escalationRunEvent)
      .where(
        and(
          eq(escalationRunEvent.workspaceId, ctx.workspace.id),
          inArray(escalationRunEvent.type, [
            "notify_queued",
            "delivery_succeeded",
            "delivery_failed",
            "delivery_skipped",
          ]),
          sql`(
            json_extract(${escalationRunEvent.metadata}, '$.userId') = ${parsed.pagedUserId}
            OR EXISTS (
              SELECT 1 FROM json_each(${escalationRunEvent.metadata}, '$.userIds')
              WHERE value = ${parsed.pagedUserId}
            )
          )`,
        ),
      );
    conditions.push(inArray(escalationRun.id, runsPagedToUser));
  }
  
  const limit = parsed?.limit ?? 50;
  const offset = parsed?.offset ?? 0;
  const data = await db
    .select()
    .from(escalationRun)
    .where(and(...conditions))
    .orderBy(desc(escalationRun.id))
    .limit(limit)
    .offset(offset)
    .all();

  // A short page is the last page, so the count is only needed for a full one.
  let totalSize = offset + data.length;
  if (data.length === limit || (data.length === 0 && offset > 0)) {
    const countRow = await db
      .select({ count: sql<number>`count(*)` })
      .from(escalationRun)
      .where(and(...conditions))
      .get();
    totalSize = countRow?.count ?? totalSize;
  }

  return { data, totalSize };
}
