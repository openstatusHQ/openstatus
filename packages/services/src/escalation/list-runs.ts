import { and, desc, eq, inArray, lt, sql } from "@openstatus/db";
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
  nextCursor: number | null;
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
  // Keyset pagination, newest first: `cursor` is the last id of the
  // previous page. Run ids are immutable, so a run changing open state
  // between pages can never cross the boundary.
  if (parsed?.cursor !== undefined) {
    conditions.push(lt(escalationRun.id, parsed.cursor));
  }

  const limit = parsed?.limit ?? 50;
  const rows = await db
    .select()
    .from(escalationRun)
    .where(and(...conditions))
    .orderBy(desc(escalationRun.id))
    .limit(limit + 1)
    .all();

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data.at(-1);
  return {
    data,
    nextCursor: hasMore && last ? last.id : null,
  };
}
