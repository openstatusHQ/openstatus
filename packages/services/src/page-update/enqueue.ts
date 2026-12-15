import { eq } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { enqueue, forgetMany } from "@openstatus/outbox";

import type { DB, ServiceContext } from "../context";
import { isFeatureEnabled } from "../features";
import type { Workspace } from "../types";
import {
  type PageUpdateType,
  pageOrderingKey,
  pageUpdateFanout,
  pageUpdateSubjectKey,
} from "./kinds";

/**
 * While the flag exists, the outbox path runs only for workspaces it lists,
 * or for every workspace when `OPENSTATUS_FEATURES` names the flag.
 */
export function isSubscriberOutboxEnabled(
  workspace: Pick<Workspace, "id">,
): boolean {
  return isFeatureEnabled(workspace, "subscriber-outbox");
}

/** The columns of an update row its subject key is built from. */
export type PageUpdateRef = { id: number; createdAt: Date | null };

/**
 * On the caller's transaction, so it commits with the update or not at all.
 * The dedup key makes a second call for the same update a no-op.
 */
export async function enqueuePageUpdateFanout(args: {
  tx: DB;
  ctx: ServiceContext;
  type: PageUpdateType;
  update: PageUpdateRef;
  pageId: number | null;
}): Promise<boolean> {
  const { tx, ctx, type, update, pageId } = args;
  if (!ctx.workspace.limits["status-subscribers"]) return false;
  if (pageId === null) return false;

  const subjectKey = pageUpdateSubjectKey(type, update.id, update.createdAt);
  await enqueue(tx, pageUpdateFanout, {
    dedupKey: subjectKey,
    subjectKey,
    orderingKey: pageOrderingKey(pageId),
    workspaceId: ctx.workspace.id,
    payload: { type, updateId: update.id },
  });
  return true;
}

/**
 * For `notify*`, which read the update before this transaction: enqueues only
 * if the update still exists as read, so a delete in between wins.
 */
export async function enqueuePageUpdateFanoutIfCurrent(
  args: Parameters<typeof enqueuePageUpdateFanout>[0],
): Promise<boolean> {
  const table =
    args.type === "status_report_update"
      ? statusReportUpdate
      : maintenanceUpdate;
  const current = await args.tx
    .select({ createdAt: table.createdAt })
    .from(table)
    .where(eq(table.id, args.update.id))
    .get();
  if (!current) return false;
  if (current.createdAt?.getTime() !== args.update.createdAt?.getTime()) {
    return false;
  }
  return enqueuePageUpdateFanout(args);
}

/**
 * The mutations' `notify`: enqueues only when it is set and the flag is on.
 * With the flag off `notify` is ignored and callers dispatch through
 * `notifyStatusReport` / `notifyMaintenance` as before.
 */
export async function enqueuePageUpdateOnNotify(args: {
  tx: DB;
  ctx: ServiceContext;
  notify: boolean | undefined;
  type: PageUpdateType;
  update: PageUpdateRef;
  pageId: number | null;
}): Promise<boolean> {
  const { notify, ...rest } = args;
  if (!notify || !isSubscriberOutboxEnabled(args.ctx.workspace)) return false;
  return enqueuePageUpdateFanout(rest);
}

const subjectKeysOf = (type: PageUpdateType, updates: PageUpdateRef[]) =>
  updates.map((update) =>
    pageUpdateSubjectKey(type, update.id, update.createdAt),
  );

/**
 * On the caller's transaction, so nothing is sent for an update that no longer
 * exists. Not gated on the flag, so it runs for every workspace.
 */
export async function forgetPageUpdateDeliveries(args: {
  tx: DB;
  type: PageUpdateType;
  updates: PageUpdateRef[];
}): Promise<void> {
  await forgetMany(args.tx, {
    subjectKeys: subjectKeysOf(args.type, args.updates),
  });
}

type CascadeScope =
  | { statusReportId: number }
  | { maintenanceId: number }
  | { pageId: number };

/** An update a cascade deletes, with the report or maintenance it is on. */
type CascadedUpdate = PageUpdateRef & { parentId: number };

/**
 * The updates a cascade from this report, maintenance or page is about to
 * delete: read before the delete, since their keys need their columns.
 */
async function listCascadedPageUpdates(
  tx: DB,
  scope: CascadeScope,
): Promise<{ type: PageUpdateType; updates: CascadedUpdate[] }[]> {
  const reportColumns = {
    id: statusReportUpdate.id,
    createdAt: statusReportUpdate.createdAt,
    parentId: statusReportUpdate.statusReportId,
  };
  const maintenanceColumns = {
    id: maintenanceUpdate.id,
    createdAt: maintenanceUpdate.createdAt,
    parentId: maintenanceUpdate.maintenanceId,
  };

  if ("statusReportId" in scope) {
    const updates = await tx
      .select(reportColumns)
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, scope.statusReportId))
      .all();
    return [{ type: "status_report_update", updates }];
  }
  if ("maintenanceId" in scope) {
    const updates = await tx
      .select(maintenanceColumns)
      .from(maintenanceUpdate)
      .where(eq(maintenanceUpdate.maintenanceId, scope.maintenanceId))
      .all();
    return [{ type: "maintenance_update", updates }];
  }
  const reportUpdates = await tx
    .select(reportColumns)
    .from(statusReportUpdate)
    .innerJoin(
      statusReport,
      eq(statusReport.id, statusReportUpdate.statusReportId),
    )
    .where(eq(statusReport.pageId, scope.pageId))
    .all();
  const maintenanceUpdates = await tx
    .select(maintenanceColumns)
    .from(maintenanceUpdate)
    .innerJoin(maintenance, eq(maintenance.id, maintenanceUpdate.maintenanceId))
    .where(eq(maintenance.pageId, scope.pageId))
    .all();
  return [
    { type: "status_report_update", updates: reportUpdates },
    { type: "maintenance_update", updates: maintenanceUpdates },
  ];
}

/**
 * `forgetPageUpdateDeliveries` for every update a cascade from this report,
 * maintenance or page deletes. Call it before the delete, on its transaction.
 * Returns those updates by type, for the caller's own `deleted` events.
 */
export async function forgetCascadedPageUpdates(args: {
  tx: DB;
  scope: CascadeScope;
}): Promise<Record<PageUpdateType, CascadedUpdate[]>> {
  const cascaded = await listCascadedPageUpdates(args.tx, args.scope);
  await forgetMany(args.tx, {
    subjectKeys: cascaded.flatMap(({ type, updates }) =>
      subjectKeysOf(type, updates),
    ),
  });
  const byType: Record<PageUpdateType, CascadedUpdate[]> = {
    status_report_update: [],
    maintenance_update: [],
  };
  for (const { type, updates } of cascaded) byType[type] = updates;
  return byType;
}
