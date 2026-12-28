import {
  and,
  count,
  db as defaultDb,
  eq,
  inArray,
  isNull,
  ne,
  not,
} from "@openstatus/db";
import { monitorInMaintenance } from "@openstatus/db/src/maintenance";
import {
  type MonitorPeriodicity,
  monitor,
  monitorStatusTable,
} from "@openstatus/db/src/schema";

import type { DrizzleClient } from "../context";

type ReadDb = Pick<DrizzleClient, "select">;

function scheduled(periodicity: MonitorPeriodicity) {
  return [
    eq(monitor.periodicity, periodicity),
    eq(monitor.active, true),
    isNull(monitor.deletedAt),
    ne(monitor.jobType, "heartbeat"),
  ];
}

/**
 * Monitors the checker cron dispatches for a periodicity, across workspaces,
 * minus those in a pause-mode maintenance.
 */
export async function listMonitorsToCheck(args: {
  periodicity: MonitorPeriodicity;
  now?: Date;
  db?: ReadDb;
}) {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  return db
    .select({
      id: monitor.id,
      workspaceId: monitor.workspaceId,
      jobType: monitor.jobType,
      status: monitor.status,
      regions: monitor.regions,
      url: monitor.url,
      method: monitor.method,
      body: monitor.body,
      headers: monitor.headers,
      timeout: monitor.timeout,
      degradedAfter: monitor.degradedAfter,
      assertions: monitor.assertions,
      otelEndpoint: monitor.otelEndpoint,
      otelHeaders: monitor.otelHeaders,
      retry: monitor.retry,
      followRedirects: monitor.followRedirects,
      grpcService: monitor.grpcService,
      grpcTls: monitor.grpcTls,
    })
    .from(monitor)
    .where(
      and(
        ...scheduled(args.periodicity),
        not(monitorInMaintenance(db, { at: now, mode: "pause" })),
      ),
    )
    .all();
}

/** How many monitors `listMonitorsToCheck` leaves out for a pause-mode maintenance. */
export async function countPausedMonitors(args: {
  periodicity: MonitorPeriodicity;
  now?: Date;
  db?: ReadDb;
}): Promise<number> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const row = await db
    .select({ count: count() })
    .from(monitor)
    .where(
      and(
        ...scheduled(args.periodicity),
        monitorInMaintenance(db, { at: now, mode: "pause" }),
      ),
    )
    .get();
  return row?.count ?? 0;
}

const DEFAULT_STATUS_CHUNK_SIZE = 500;

/** Raw per-region status rows of the given monitors, unparsed. */
export async function listMonitorRegionStatuses(args: {
  monitorIds: number[];
  db?: ReadDb;
  chunkSize?: number;
}) {
  if (args.monitorIds.length === 0) return [];
  const db = args.db ?? defaultDb;
  const chunkSize = Math.max(1, args.chunkSize ?? DEFAULT_STATUS_CHUNK_SIZE);
  const rows: {
    monitorId: number;
    region: string;
    status: (typeof monitorStatusTable.$inferSelect)["status"];
  }[] = [];
  for (let i = 0; i < args.monitorIds.length; i += chunkSize) {
    const chunk = args.monitorIds.slice(i, i + chunkSize);
    const chunkRows = await db
      .select({
        monitorId: monitorStatusTable.monitorId,
        region: monitorStatusTable.region,
        status: monitorStatusTable.status,
      })
      .from(monitorStatusTable)
      .where(inArray(monitorStatusTable.monitorId, chunk))
      .all();
    rows.push(...chunkRows);
  }
  return rows;
}
