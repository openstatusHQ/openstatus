import { event } from "@openstatus/db/src/schema";
import { enqueue } from "@openstatus/outbox";
import {
  type SubscribableEventType,
  TEST_EVENT_TYPE,
  type WebhookEvent,
  parseEventData,
} from "@openstatus/webhook";

import type { DB, ServiceContext } from "../context";
import { isFeatureEnabled } from "../features";
import type { Workspace } from "../types";
import { eventSubjectKey, webhookFanout } from "./kinds";

/** What a mutation records: any catalog type but `webhook.test`. */
export type EmittableEvent = Extract<
  WebhookEvent,
  { type: SubscribableEventType }
>;

/** Rows per insert: three bound values each, well under SQLite's limit. */
const INSERT_CHUNK = 200;

/**
 * While the flag exists, events are recorded only for workspaces it lists, or
 * for every workspace when `OPENSTATUS_FEATURES` names the flag.
 */
export function isWebhookEventsEnabled(workspace: Pick<Workspace, "id">) {
  return isFeatureEnabled(workspace, "webhook-events");
}

// Keys already recorded per transaction: a mutation that runs another inside
// its transaction (a report edit that edits its latest update) records one
// `*.updated`, not two. Keyed on the handle, so it lives as long as the tx.
const recorded = new WeakMap<object, Set<string>>();

/**
 * Record an event inside the caller's transaction and enqueue its fan-out on
 * the same transaction, so both commit with the mutation or not at all. A
 * no-op unless the `webhook-events` flag is on for the workspace.
 *
 * Fail-closed like `emitAudit`: a type or `data` the catalog does not accept
 * throws and rolls the mutation back. The same type and `data` twice in one
 * transaction is recorded once. Returns the event id, or `null` when nothing
 * was recorded.
 */
export async function emitEvent(
  tx: DB,
  ctx: ServiceContext,
  entry: EmittableEvent,
): Promise<number | null> {
  const [id] = await emitEvents(tx, ctx, [entry]);
  return id ?? null;
}

/** `emitEvent` for many events, as one insert and one enqueue per chunk. */
export async function emitEvents(
  tx: DB,
  ctx: ServiceContext,
  entries: readonly EmittableEvent[],
): Promise<number[]> {
  if (entries.length === 0 || !isWebhookEventsEnabled(ctx.workspace)) {
    return [];
  }

  const seen = recorded.get(tx) ?? new Set<string>();
  recorded.set(tx, seen);
  const values: {
    workspaceId: number;
    type: string;
    data: Record<string, string>;
  }[] = [];
  for (const entry of entries) {
    const parsed = parseEventData(entry.type, entry.data);
    if (parsed.type === TEST_EVENT_TYPE) {
      throw new Error(
        `${TEST_EVENT_TYPE} is sent by sendWebhookTestEvent only`,
      );
    }
    const data: Record<string, string> = parsed.data;
    const key = `${ctx.workspace.id}:${parsed.type}:${JSON.stringify(data)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    values.push({ workspaceId: ctx.workspace.id, type: parsed.type, data });
  }

  const ids: number[] = [];
  for (let start = 0; start < values.length; start += INSERT_CHUNK) {
    const rows = await tx
      .insert(event)
      .values(values.slice(start, start + INSERT_CHUNK))
      .returning({ id: event.id });
    ids.push(...rows.map((row) => row.id));
  }
  if (ids.length === 0) return [];

  await enqueue(
    tx,
    webhookFanout,
    ids.map((eventId) => ({
      dedupKey: eventSubjectKey(eventId),
      subjectKey: eventSubjectKey(eventId),
      workspaceId: ctx.workspace.id,
      payload: { eventId },
    })),
  );
  return ids;
}
