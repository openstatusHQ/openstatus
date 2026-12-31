import { and, asc, desc, eq, inArray, notInArray, sql } from "@openstatus/db";
import { escalationRun, escalationRunEvent } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import {
  type ListEscalationRunsInput,
  listEscalationRunsInputSchema,
} from "./schemas";

type EscalationRunCursor = NonNullable<
  NonNullable<ListEscalationRunsInput>["cursor"]
>;

const isOpenRunOrder = sql<number>`case
  when ${escalationRun.status} in ('running', 'acknowledged') then 0
  else 1
end`;

export async function listEscalationRuns(args: {
  ctx: ServiceContext;
  input?: ListEscalationRunsInput;
}): Promise<{
  data: EscalationRun[];
  nextCursor: EscalationRunCursor | null;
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
          // Match either recorded shape: delivery events carry a scalar
          // `userId`; `notify_queued` covers every target of a step, so
          // the interpreter records a `userIds` array there.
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
  if (parsed?.cursor !== undefined) {
    const cursorOpenOrder = parsed.cursor.open ? 0 : 1;
    conditions.push(
      sql`(
        ${isOpenRunOrder} > ${cursorOpenOrder}
        or (
          ${isOpenRunOrder} = ${cursorOpenOrder}
          and ${escalationRun.id} < ${parsed.cursor.id}
        )
      )`,
    );
    // The seek boundary is only stable for runs that keep their open
    // state. A run that flipped since the last page would move across it
    // (and reappear, or vanish forever), so every id already returned is
    // excluded by primary key instead.
    if (parsed.cursor.seen?.length) {
      conditions.push(notInArray(escalationRun.id, parsed.cursor.seen));
    }
  }

  const limit = parsed?.limit ?? 50;
  const rows = await db
    .select()
    .from(escalationRun)
    .where(and(...conditions))
    .orderBy(asc(isOpenRunOrder), desc(escalationRun.id))
    .limit(limit + 1)
    .all();

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      hasMore && last
        ? {
            open: last.status === "running" || last.status === "acknowledged",
            id: last.id,
            seen: [
              ...(parsed?.cursor?.seen ?? []),
              ...data.map((row) => row.id),
            ],
          }
        : null,
  };
}
