import { and, desc, eq, getTableColumns } from "@openstatus/db";
import { type AlertEvent, alertEvent } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import { requireFeature } from "../features";
import { GetAlertEventInput, ListAlertEventsInput } from "./schemas";

const RECENT_EVENTS = 50;

export type AlertEventSummary = Omit<AlertEvent, "body">;

/** A source's latest requests, rejected ones included, newest first, without bodies. */
export async function listAlertEvents(args: {
  ctx: ServiceContext;
  input: ListAlertEventsInput;
}): Promise<AlertEventSummary[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const input = ListAlertEventsInput.parse(args.input);
  const { body: _body, ...columns } = getTableColumns(alertEvent);
  return getReadDb(ctx)
    .select(columns)
    .from(alertEvent)
    .where(
      and(
        eq(alertEvent.workspaceId, ctx.workspace.id),
        eq(alertEvent.sourceId, input.sourceId),
      ),
    )
    .orderBy(desc(alertEvent.id))
    .limit(RECENT_EVENTS)
    .all();
}

/** One event with its body. */
export async function getAlertEvent(args: {
  ctx: ServiceContext;
  input: GetAlertEventInput;
}): Promise<AlertEvent> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const input = GetAlertEventInput.parse(args.input);
  const row = await getReadDb(ctx)
    .select()
    .from(alertEvent)
    .where(
      and(
        eq(alertEvent.id, input.id),
        eq(alertEvent.workspaceId, ctx.workspace.id),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("alert_event", input.id);
  return row;
}
