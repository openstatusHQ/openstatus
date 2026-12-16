import { db } from "@openstatus/db";
import { type Store, createOutbox, createStore } from "@openstatus/outbox";

import { LANES, type Lane } from "../outbox";
import {
  type MonitorNotificationHandlerDeps,
  attachMonitorNotificationHandler,
} from "../outbox/handlers";

/** The real alert handler over the real store, claiming only this workspace's rows. */
export function createAlertOutbox(
  workspaceId: number,
  options: { deps?: MonitorNotificationHandlerDeps; store?: Store } = {},
) {
  const outbox = createOutbox<Lane>({
    store: options.store ?? createStore(db, { workspaceIds: [workspaceId] }),
    lanes: LANES,
  });
  attachMonitorNotificationHandler(outbox, options.deps);
  return outbox;
}
