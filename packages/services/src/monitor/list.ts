import {
  type SQL,
  aliasedTable,
  and,
  asc,
  db as defaultDb,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  notExists,
  or,
  sql,
} from "@openstatus/db";
import {
  type ActiveMaintenance,
  activeMaintenanceByMonitor,
} from "@openstatus/db/src/maintenance";
import {
  monitorIncidentTable,
  monitor,
  monitorTag,
  monitorTagsToMonitors,
  notification,
  notificationsToMonitors,
  privateLocation,
  privateLocationToMonitors,
  selectMonitorIncidentSchema,
  selectMonitorSchema,
  selectMonitorTagSchema,
  selectNotificationSchema,
  selectPrivateLocationSchema,
} from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { DB, ServiceContext } from "../context";
import { NotFoundError } from "../errors";
import type {
  MonitorIncident,
  Monitor,
  MonitorTag,
  Notification,
  PrivateLocation,
} from "../types";
import { findMissingMonitorId, getMonitorInWorkspace } from "./internal";
import {
  GetMonitorInput,
  ListMonitorRowsInput,
  ListMonitorsInput,
} from "./schemas";

const newer = aliasedTable(monitorIncidentTable, "newer");

export type MonitorListItem = Monitor & {
  tags: MonitorTag[];
  /** Only the open outage and the latest one, newest first. */
  incidents: MonitorIncident[];
  /** The maintenance window or status-page maintenance it is in right now. */
  maintenance: ActiveMaintenance | null;
};

export type MonitorWithRelations = Monitor & {
  tags: MonitorTag[];
  /** Only the open outage and the latest one, newest first. */
  incidents: MonitorIncident[];
  maintenance: ActiveMaintenance | null;
  notifications: Notification[];
  privateLocations: PrivateLocation[];
};

export type ListMonitorsResult = {
  items: MonitorListItem[];
  totalSize: number;
};

/**
 * Batched enrichment for a list of monitors — loads tags + incidents in
 * two IN queries (three if notifications / privateLocations are also
 * requested). Avoids the per-row pattern that pairs badly with dashboards
 * that don't paginate.
 */
async function enrichMonitorsBatch(
  db: DB,
  rows: Array<typeof monitor.$inferSelect>,
  workspaceId: number,
  include: { notifications?: boolean; privateLocations?: boolean } = {},
): Promise<MonitorWithRelations[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  // Explicit column selection (not `select()`) keeps the join row shape in
  // our hands instead of relying on drizzle's auto-derived `row.<table_name>`
  // keys, which are named after the JS variable and silently break on
  // schema rename.
  const [tagRows, incidentRows, notifRows, locRows, maintenanceByMonitor] =
    await Promise.all([
      db
        .select({
          monitorId: monitorTagsToMonitors.monitorId,
          tag: monitorTag,
        })
        .from(monitorTag)
        .innerJoin(
          monitorTagsToMonitors,
          eq(monitorTagsToMonitors.monitorTagId, monitorTag.id),
        )
        .where(
          and(
            inArray(monitorTagsToMonitors.monitorId, ids),
            eq(monitorTag.workspaceId, workspaceId),
          ),
        )
        .all(),
      db
        .select()
        .from(monitorIncidentTable)
        .where(
          and(
            inArray(monitorIncidentTable.monitorId, ids),
            // Scope to caller's workspace — defence-in-depth in case an
            // incident.monitorId somehow points cross-workspace. The
            // `incident.monitorId` FK doesn't enforce workspace ownership.
            eq(monitorIncidentTable.workspaceId, workspaceId),
            or(
              isNull(monitorIncidentTable.resolvedAt),
              notExists(
                db
                  .select({ id: newer.id })
                  .from(newer)
                  .where(
                    and(
                      eq(newer.monitorId, monitorIncidentTable.monitorId),
                      gt(newer.startedAt, monitorIncidentTable.startedAt),
                    ),
                  ),
              ),
            ),
          ),
        )
        .orderBy(desc(monitorIncidentTable.startedAt))
        .all(),
      include.notifications
        ? db
            .select({
              monitorId: notificationsToMonitors.monitorId,
              notification,
            })
            .from(notification)
            .innerJoin(
              notificationsToMonitors,
              eq(notificationsToMonitors.notificationId, notification.id),
            )
            .where(
              and(
                inArray(notificationsToMonitors.monitorId, ids),
                eq(notification.workspaceId, workspaceId),
              ),
            )
            .all()
        : Promise.resolve([]),
      include.privateLocations
        ? db
            .select({
              monitorId: privateLocationToMonitors.monitorId,
              location: privateLocation,
            })
            .from(privateLocation)
            .innerJoin(
              privateLocationToMonitors,
              eq(
                privateLocationToMonitors.privateLocationId,
                privateLocation.id,
              ),
            )
            .where(
              and(
                inArray(privateLocationToMonitors.monitorId, ids),
                eq(privateLocation.workspaceId, workspaceId),
              ),
            )
            .all()
        : Promise.resolve([]),
      activeMaintenanceByMonitor(db, workspaceId, ids, new Date()),
    ]);

  const tagsByMonitor = new Map<number, MonitorTag[]>();
  for (const row of tagRows) {
    const tag = selectMonitorTagSchema.parse(row.tag);
    const arr = tagsByMonitor.get(row.monitorId);
    if (arr) arr.push(tag);
    else tagsByMonitor.set(row.monitorId, [tag]);
  }

  const incidentsByMonitor = new Map<number, MonitorIncident[]>();
  for (const row of incidentRows) {
    if (row.monitorId == null) continue;
    const incident = selectMonitorIncidentSchema.parse(row);
    const arr = incidentsByMonitor.get(row.monitorId);
    if (arr) arr.push(incident);
    else incidentsByMonitor.set(row.monitorId, [incident]);
  }

  const notifsByMonitor = new Map<number, Notification[]>();
  for (const row of notifRows) {
    const parsed = selectNotificationSchema.parse(row.notification);
    const arr = notifsByMonitor.get(row.monitorId);
    if (arr) arr.push(parsed);
    else notifsByMonitor.set(row.monitorId, [parsed]);
  }

  const locsByMonitor = new Map<number, PrivateLocation[]>();
  for (const row of locRows) {
    if (row.monitorId == null) continue;
    const parsed = selectPrivateLocationSchema.parse(row.location);
    const arr = locsByMonitor.get(row.monitorId);
    if (arr) arr.push(parsed);
    else locsByMonitor.set(row.monitorId, [parsed]);
  }

  return rows.map((r) => ({
    ...selectMonitorSchema.parse(r),
    tags: tagsByMonitor.get(r.id) ?? [],
    incidents: incidentsByMonitor.get(r.id) ?? [],
    notifications: notifsByMonitor.get(r.id) ?? [],
    privateLocations: locsByMonitor.get(r.id) ?? [],
    maintenance: maintenanceByMonitor.get(r.id) ?? null,
  }));
}

export async function listMonitors(args: {
  ctx: ServiceContext;
  input: ListMonitorsInput;
}): Promise<ListMonitorsResult> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = ListMonitorsInput.parse(args.input);
  const db = ctx.db ?? defaultDb;

  const conditions: SQL[] = [
    eq(monitor.workspaceId, ctx.workspace.id),
    isNull(monitor.deletedAt),
  ];
  const whereClause = and(...conditions);

  const rows = await db
    .select()
    .from(monitor)
    .where(whereClause)
    .orderBy(
      input.order === "asc" ? asc(monitor.active) : desc(monitor.active),
      input.order === "asc" ? asc(monitor.createdAt) : desc(monitor.createdAt),
    )
    .limit(input.limit)
    .offset(input.offset)
    .all();

  // A short page is the last page, so the total is already known and the
  // extra `count(*)` is only paid when a full page comes back — or when an
  // empty page leaves it ambiguous whether we ran off the end. The tRPC
  // `list` procedure discards `totalSize` entirely.
  let totalSize = input.offset + rows.length;
  if (rows.length === input.limit || (rows.length === 0 && input.offset > 0)) {
    const countRow = await db
      .select({ count: sql<number>`count(*)` })
      .from(monitor)
      .where(whereClause)
      .get();
    totalSize = countRow?.count ?? totalSize;
  }

  const enriched = await enrichMonitorsBatch(db, rows, ctx.workspace.id);
  // `list` only exposes tags + incidents to match the tRPC `list` shape.
  const items: MonitorListItem[] = enriched.map(
    ({ notifications: _n, privateLocations: _p, ...rest }) => rest,
  );
  return { items, totalSize };
}

export async function getMonitor(args: {
  ctx: ServiceContext;
  input: GetMonitorInput;
}): Promise<MonitorWithRelations> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = GetMonitorInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const record = await getMonitorInWorkspace({
    tx: db,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
  const [enriched] = await enrichMonitorsBatch(db, [record], ctx.workspace.id, {
    notifications: true,
    privateLocations: true,
  });
  // oxlint-disable-next-line typescript/no-non-null-assertion -- always defined for len === 1
  return enriched!;
}

/** One monitor in the caller's workspace, raw DB shape, without relations. */
export async function getMonitorRow(args: {
  ctx: ServiceContext;
  input: GetMonitorInput;
}): Promise<typeof monitor.$inferSelect> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = GetMonitorInput.parse(args.input);
  return getMonitorInWorkspace({
    tx: ctx.db ?? defaultDb,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
}

/** `null` for a stored row that no longer matches the monitor schema. */
export function parseMonitorRow(row: unknown): Monitor | null {
  const parsed = selectMonitorSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

/**
 * A page of monitors without relations, in id order. Rows that no longer
 * parse are skipped but still counted in `totalSize`.
 */
export async function listMonitorRows(args: {
  ctx: ServiceContext;
  input: ListMonitorRowsInput;
}): Promise<{ monitors: Monitor[]; totalSize: number }> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = ListMonitorRowsInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const where = and(
    eq(monitor.workspaceId, ctx.workspace.id),
    isNull(monitor.deletedAt),
  );

  const [countRow, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(monitor)
      .where(where)
      .get(),
    db
      .select()
      .from(monitor)
      .where(where)
      .orderBy(asc(monitor.id))
      .limit(input.limit)
      .offset(input.offset)
      .all(),
  ]);

  const monitors: Monitor[] = [];
  for (const row of rows) {
    const parsed = parseMonitorRow(row);
    if (parsed) monitors.push(parsed);
  }
  return { monitors, totalSize: countRow?.count ?? 0 };
}

/** Throws `NotFoundError` for the first id that is not a live monitor of the workspace. */
export async function assertMonitorsInWorkspace(args: {
  ctx: ServiceContext;
  input: { ids: number[] };
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const missing = await findMissingMonitorId({
    tx: ctx.db ?? defaultDb,
    workspaceId: ctx.workspace.id,
    ids: args.input.ids,
  });
  if (missing !== undefined) throw new NotFoundError("monitor", missing);
}
