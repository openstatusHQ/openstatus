import type { Event } from "@openstatus/proto/event/v1";
import type { EventRecord } from "@openstatus/services";

/** The thin envelope, as a webhook endpoint receives it in the body. */
export function eventToProto(row: EventRecord): Event {
  return {
    $typeName: "openstatus.event.v1.Event" as const,
    id: String(row.id),
    type: row.type,
    timestamp: row.createdAt.toISOString(),
    data: row.data,
  };
}
