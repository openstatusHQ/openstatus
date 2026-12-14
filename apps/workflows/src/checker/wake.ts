import { getOutbox } from "../outbox";
import { enqueueOutbox } from "./outbox";
import type { OutboxRowRef, OutboxTarget } from "./transition";

/**
 * Wakes the drainer of the store a transition wrote to. The rows are durable
 * either way; without an instance (tests, scripts) the minute drain finds them.
 */
export function wakeAlertDrainer(transition: {
  outboxTarget: OutboxTarget;
  outboxRows: OutboxRowRef[];
}): void {
  if (transition.outboxRows.length === 0) return;
  if (transition.outboxTarget === "generic") {
    getOutbox()?.wake("alerts");
    return;
  }
  enqueueOutbox(transition.outboxRows.map((row) => row.id));
}
