import { and, desc, eq, sql } from "@openstatus/db";
import { event } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import type { EventRecord } from "../types";
import { EventIdInput, ListEventsInput } from "./schemas";

// Events carry only a type and ids. Browsing them needs `incidents:read`, whatever
// resource they name; a delivery's own event is readable with
// `notifications:read` too.

/** The workspace's events, newest first, optionally of one type. */
export async function listEvents(args: {
  ctx: ServiceContext;
  input?: ListEventsInput;
}): Promise<{ data: EventRecord[]; totalSize: number }> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = ListEventsInput.parse(args.input ?? {});
  const db = getReadDb(ctx);

  const where = and(
    eq(event.workspaceId, ctx.workspace.id),
    input.type !== undefined ? eq(event.type, input.type) : undefined,
  );
  const data = await db
    .select()
    .from(event)
    .where(where)
    .orderBy(desc(event.id))
    .limit(input.limit)
    .offset(input.offset)
    .all();

  // A short page is the last page, so the count is only needed for a full one.
  let totalSize = input.offset + data.length;
  if (data.length === input.limit || (data.length === 0 && input.offset > 0)) {
    const countRow = await db
      .select({ count: sql<number>`count(*)` })
      .from(event)
      .where(where)
      .get();
    totalSize = countRow?.count ?? totalSize;
  }

  return { data, totalSize };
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
