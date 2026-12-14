import { and, desc, eq, lt } from "@openstatus/db";
import { event } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import type { EventRecord } from "../types";
import { EventIdInput, ListEventsInput } from "./schemas";

// Events carry only the ids of status reports, maintenances and incidents, so
// browsing them needs `incidents:read`; a delivery's own event is readable with
// `notifications:read` too. Not gated on the flag: a workspace without it has none.

/**
 * The workspace's events, newest first, optionally of one type. Pass the
 * previous page's `nextCursor` as `cursor`; it is `null` on the last page.
 */
export async function listEvents(args: {
  ctx: ServiceContext;
  input?: ListEventsInput;
}): Promise<{ data: EventRecord[]; nextCursor: number | null }> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = ListEventsInput.parse(args.input ?? {});
  const db = getReadDb(ctx);

  const rows = await db
    .select()
    .from(event)
    .where(
      and(
        eq(event.workspaceId, ctx.workspace.id),
        input.type !== undefined ? eq(event.type, input.type) : undefined,
        input.cursor !== undefined ? lt(event.id, input.cursor) : undefined,
      ),
    )
    .orderBy(desc(event.id))
    .limit(input.limit + 1)
    .all();

  const data = rows.slice(0, input.limit);
  const last = data.at(-1);
  return {
    data,
    nextCursor: rows.length > input.limit && last ? last.id : null,
  };
}

export async function getEvent(args: {
  ctx: ServiceContext;
  input: EventIdInput;
}): Promise<EventRecord> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = EventIdInput.parse(args.input);
  const row = await getReadDb(ctx)
    .select()
    .from(event)
    .where(and(eq(event.id, input.id), eq(event.workspaceId, ctx.workspace.id)))
    .get();
  if (!row) throw new NotFoundError("event", input.id);
  return row;
}
