import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Outbox kinds for inbound alerts. Imported by the enqueue side (the ingest
// route) and the delivery side (apps/workflows), so it imports nothing that
// cannot run on Edge.

// A retrying row holds back its source's later events until it settles or
// passes this deadline, so it bounds how long one source can stall.
const PROCESS_DEADLINE_SECONDS = 60 * 60;

const processPayload = z.object({ eventId: z.number().int() });
export type AlertEventProcessPayload = z.infer<typeof processPayload>;

/**
 * One per `alert_event`: maps it and applies the alerts it yields. The
 * `ingest` lane polls: these rows are written by apps/server.
 */
export const alertEventProcess = defineKind({
  kind: "alert_event.process",
  lane: "ingest",
  payload: processPayload,
  deadlineSeconds: PROCESS_DEADLINE_SECONDS,
  retentionDays: 7,
});

export function alertEventDedupKey(eventId: number): string {
  return `alert_event:${eventId}`;
}

/** Subject and ordering key: a source's events run in the order received. */
export function alertSourceKey(sourceId: number): string {
  return `alert_source:${sourceId}`;
}
