import { type SQL, sql } from "@openstatus/db";
import type { MonitorStatus } from "@openstatus/db/src/schema";
import { monitor, monitorStatusTable } from "@openstatus/db/src/schema";

export type QuorumParams = {
  toStatus: MonitorStatus;
  regionsJson: string;
  regionCount: number;
};

/**
 * The rule itself: `affected >= total / 2`, without floating point. Every other
 * expression in this file — and every caller — goes through it, so a change to
 * how quorum is decided happens here and nowhere else.
 */
export function quorumMetSql(affected: SQL, total: SQL): SQL {
  return sql`${affected} * 2 >= ${total}`;
}

/** At an exact half two statuses can both hold a quorum; only the worse one counts. */
export function outrankedSql(
  status: SQL,
  total: SQL,
  countOf: (worse: MonitorStatus) => SQL,
): SQL {
  return sql`((${status} <> 'error' AND ${quorumMetSql(countOf("error"), total)})
    OR (${status} = 'active' AND ${quorumMetSql(countOf("degraded"), total)}))`;
}

/** Regions of this monitor currently reporting `toStatus`. Correlates on `monitor.id`. */
export function quorumCountSql({
  toStatus,
  regionsJson,
}: Pick<QuorumParams, "toStatus" | "regionsJson">): SQL {
  return sql`(SELECT count(*) FROM ${monitorStatusTable}
    WHERE ${monitorStatusTable.monitorId} = ${monitor.id}
      AND ${monitorStatusTable.status} = ${toStatus}
      AND ${monitorStatusTable.region} IN (SELECT value FROM json_each(${regionsJson})))`;
}

/** Hot path: the region list arrives as a bound JSON array. */
export function quorumGuardSql(params: QuorumParams): SQL {
  const { toStatus, regionsJson, regionCount } = params;
  const total = sql`${regionCount}`;
  return sql`(${regionCount} > 0
    AND ${quorumMetSql(quorumCountSql(params), total)}
    AND NOT ${outrankedSql(sql`${toStatus}`, total, (worse) =>
      quorumCountSql({ toStatus: worse, regionsJson }),
    )})`;
}

/**
 * `monitor.regions` is a comma-joined text column. Deriving the count and
 * membership in SQL is only worth it where the monitor row is not already in
 * hand — currently just the drift sweep, which scans every monitor at once.
 */
export function csvRegionCountSql(): SQL {
  // distinct, like uniqueRegions: stored regions may repeat a code
  return sql`(WITH RECURSIVE split(rest, region) AS (
      SELECT ${monitor.regions} || ',', ''
      UNION ALL
      SELECT substr(rest, instr(rest, ',') + 1), trim(substr(rest, 1, instr(rest, ',') - 1))
      FROM split WHERE rest <> ''
    ) SELECT count(DISTINCT region) FROM split WHERE region <> '')`;
}

export function csvRegionMemberSql(region: SQL): SQL {
  // spaces stripped, like uniqueRegions: older rows can hold "ams, fra"
  return sql`instr(',' || replace(${monitor.regions}, ' ', '') || ',', ',' || ${region} || ',') > 0`;
}

export function csvQuorumCountSql(status: MonitorStatus): SQL {
  return sql`(SELECT count(*) FROM ${monitorStatusTable}
    WHERE ${monitorStatusTable.monitorId} = ${monitor.id}
      AND ${monitorStatusTable.status} = ${status}
      AND ${csvRegionMemberSql(sql`${monitorStatusTable.region}`)})`;
}
