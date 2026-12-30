import { getOutbox } from "../outbox";
import type { OutboxRowRef } from "./transition";

/**
 * Wakes the `alerts` lane for the rows a transition wrote. They are durable
 * either way: the lane also polls for rows no wake announced.
 */
export function wakeAlertDrainer(transition: {
  outboxRows: OutboxRowRef[];
}): void {
  if (transition.outboxRows.length === 0) return;
  getOutbox()?.wake("alerts");
}
