import { getLogger } from "@logtape/logtape";
import { type SQL, and, db, eq, sql } from "@openstatus/db";
import { monitorInWindow } from "@openstatus/db/src/maintenance";
import type {
  NotificationOutboxPayload,
  MonitorStatus,
  NotificationProvider,
} from "@openstatus/db/src/schema";
import {
  monitorTransition,
  notificationOutbox,
  notificationOutboxEventType,
  monitorIncidentTable,
  monitor,
  monitorStatusTable,
  notification,
  notificationsToMonitors,
  outbox as genericOutbox,
  selectMonitorSchema,
} from "@openstatus/db/src/schema";
import { isFeatureEnabled, withBusyRetry } from "@openstatus/services";
import { monitorIncidentAuditStatement } from "@openstatus/services/monitor-incident";
import {
  monitorNotification,
  monitorSubjectKey,
} from "@openstatus/services/notification/kinds";
import { HEARTBEAT_REGION, statusRegions } from "@openstatus/utils";

import { checkerAudit } from "../utils/audit-log";

const logger = getLogger(["workflow"]);
import { csvRegionMemberSql, quorumCountSql, quorumGuardSql } from "./quorum";

export type EventType = (typeof notificationOutboxEventType)[number];

export const EVENT_TYPE: Record<MonitorStatus, EventType> = {
  active: "recovery",
  degraded: "degraded",
  error: "alert",
};

export type TransitionInput = {
  monitorId: number;
  region: string;
  status: MonitorStatus;
  cronTimestamp: number;
  /** When the signal was observed, if later than `cronTimestamp`; the maintenance guard reads this. */
  observedAt?: number;
  statusCode?: number;
  message?: string;
  latency?: number;
  deadlineSeconds: number;
};

export type OutboxRowRef = {
  id: number;
  notificationId: number;
  provider: NotificationProvider;
};

/** The store a transition's alerts were written to: each has its own drainer. */
export type OutboxTarget = "legacy" | "generic";

/** `monitor-outbox` workspaces write to the generic `outbox`. */
export function outboxTargetOf(workspaceId: number | null): OutboxTarget {
  return workspaceId !== null &&
    isFeatureEnabled({ id: workspaceId }, "monitor-outbox")
    ? "generic"
    : "legacy";
}

export type TransitionResult =
  | { kind: "unchanged" }
  | { kind: "monitor-missing" }
  | {
      kind: "evaluated";
      transitioned: boolean;
      quorumCount: number;
      regionCount: number;
      affectedRegions: string[];
      outboxTarget: OutboxTarget;
      outboxRows: OutboxRowRef[];
      incidentId: number | null;
      incidentCreatedId: number | null;
      incidentResolvedIds: number[];
    };

/**
 * A Cloud Tasks retry can land after a later check already reported. The stored
 * `cron_timestamp` only advances on a status change, so it cannot bound this on
 * its own.
 */
export function isStaleCheck(
  cronTimestamp: number,
  maxAgeMs: number,
  now = Date.now(),
): boolean {
  return now - cronTimestamp > maxAgeMs;
}

type JournalRow = { quorum_count: number; transitioned: number };
type OutboxInsertRow = {
  id: number;
  notification_id: number;
  incident_id: number | null;
  provider: NotificationProvider;
};

function journalStatement(
  input: TransitionInput,
  regionsJson: string,
  regionCount: number,
  guard: SQL,
) {
  const count = quorumCountSql({
    toStatus: input.status,
    regionsJson,
  });
  const transitioning = sql`${guard} AND ${monitor.status} <> ${input.status}`;

  return db.all<JournalRow>(sql`
    INSERT INTO ${monitorTransition}
      (monitor_id, region, cron_timestamp, from_status, to_status,
       quorum_count, region_count, transitioned, outbox_rows, created_at)
    SELECT
      ${monitor.id}, ${input.region}, ${input.cronTimestamp},
      ${monitor.status}, ${input.status},
      ${count}, ${regionCount},
      CASE WHEN ${transitioning} THEN 1 ELSE 0 END,
      CASE WHEN ${transitioning} THEN
        (SELECT count(*) FROM ${notificationsToMonitors}
          WHERE ${notificationsToMonitors.monitorId} = ${monitor.id})
        ELSE 0 END,
      unixepoch()
    FROM ${monitor}
    WHERE ${monitor.id} = ${input.monitorId}
    RETURNING quorum_count, transitioned
  `);
}

type IncidentRow = { id: number };

function createIncidentStatement(input: TransitionInput, guard: SQL) {
  return db.all<IncidentRow>(sql`
    INSERT INTO ${monitorIncidentTable} (monitor_id, workspace_id, started_at)
    SELECT ${monitor.id}, ${monitor.workspaceId}, ${Math.floor(input.cronTimestamp / 1000)}
    FROM ${monitor}
    WHERE ${monitor.id} = ${input.monitorId}
      AND ${monitor.status} <> ${input.status}
      AND ${guard}
      AND NOT EXISTS (
        SELECT 1 FROM ${monitorIncidentTable}
        WHERE ${monitorIncidentTable.monitorId} = ${monitor.id}
          AND ${monitorIncidentTable.resolvedAt} IS NULL)
    ON CONFLICT DO NOTHING
    RETURNING id
  `);
}

// Shared by the resolve and its audit row, so both see the same incidents.
function resolvableIncident(input: TransitionInput, guard: SQL) {
  return sql`${monitorIncidentTable.monitorId} = ${input.monitorId}
      AND ${monitorIncidentTable.resolvedAt} IS NULL
      AND EXISTS (
        SELECT 1 FROM ${monitor}
        WHERE ${monitor.id} = ${input.monitorId}
          AND ${monitor.status} <> ${input.status}
          AND ${guard})`;
}

function resolveIncidentStatement(input: TransitionInput, guard: SQL) {
  return db.all<IncidentRow>(sql`
    UPDATE ${monitorIncidentTable}
    SET resolved_at = ${Math.floor(input.cronTimestamp / 1000)}, auto_resolved = 1
    WHERE ${resolvableIncident(input, guard)}
    RETURNING id
  `);
}

const auditActor = { type: "system", job: "checker" } as const;

// Runs right after the create: `changes()` is that insert's row count, and a
// monitor holds one open incident, so this is exactly the row it wrote.
function createAuditStatement(input: TransitionInput) {
  return db.run(
    monitorIncidentAuditStatement({
      actor: auditActor,
      transition: "created",
      where: sql`${monitorIncidentTable.monitorId} = ${input.monitorId}
        AND ${monitorIncidentTable.resolvedAt} IS NULL AND changes() > 0`,
    }),
  );
}

// Runs right before the resolve, on the rows that statement will close.
function resolveAuditStatement(input: TransitionInput, guard: SQL) {
  return db.run(
    monitorIncidentAuditStatement({
      actor: auditActor,
      transition: "auto_resolved",
      resolvedAt: new Date(Math.floor(input.cronTimestamp / 1000) * 1000),
      where: resolvableIncident(input, guard),
    }),
  );
}

function outboxStatement(
  input: TransitionInput,
  payload: NotificationOutboxPayload,
  guard: SQL,
) {
  const dedupPrefix = `${input.cronTimestamp}:${input.monitorId}:${input.status}:`;

  return db.all<OutboxInsertRow>(sql`
    INSERT INTO ${notificationOutbox}
      (dedup_key, monitor_id, workspace_id, notification_id, provider, event_type,
       from_status, to_status, cron_timestamp, incident_id, payload,
       delivery_status, next_attempt_at, deadline_at, created_at)
    SELECT
      ${dedupPrefix} || ${notification.id},
      ${monitor.id}, ${monitor.workspaceId}, ${notification.id},
      ${notification.provider}, ${EVENT_TYPE[input.status]},
      ${monitor.status}, ${input.status}, ${input.cronTimestamp},
      (SELECT id FROM ${monitorIncidentTable}
        WHERE ${monitorIncidentTable.monitorId} = ${monitor.id}
          AND ${monitorIncidentTable.resolvedAt} IS NULL
        ORDER BY id DESC LIMIT 1),
      ${JSON.stringify(payload)},
      'pending',
      unixepoch(), unixepoch() + ${input.deadlineSeconds}, unixepoch()
    FROM ${monitor}
    JOIN ${notificationsToMonitors}
      ON ${notificationsToMonitors.monitorId} = ${monitor.id}
    JOIN ${notification}
      ON ${notification.id} = ${notificationsToMonitors.notificationId}
    WHERE ${monitor.id} = ${input.monitorId}
      AND ${monitor.status} <> ${input.status}
      AND ${guard}
    ON CONFLICT (dedup_key) DO NOTHING
    RETURNING id, notification_id, incident_id, provider
  `);
}

/**
 * The same insert against the generic `outbox`: what were columns are facts in
 * `payload`, and the ordering group becomes `ordering_key`. `RETURNING` reads
 * them back so the caller sees the same shape from either store.
 */
function genericOutboxStatement(
  input: TransitionInput,
  payload: NotificationOutboxPayload,
  guard: SQL,
) {
  const subjectKey = monitorSubjectKey(input.monitorId);
  const dedupPrefix = `monitor:${input.cronTimestamp}:${input.monitorId}:${input.status}:`;
  const orderingPrefix = `${subjectKey}:notification:`;

  return db.all<OutboxInsertRow>(sql`
    INSERT INTO ${genericOutbox}
      (kind, dedup_key, ordering_key, subject_key, workspace_id, payload,
       delivery_status, next_attempt_at, deadline_at, created_at)
    SELECT
      ${monitorNotification.kind},
      ${dedupPrefix} || ${notification.id},
      ${orderingPrefix} || ${notification.id},
      ${subjectKey},
      ${monitor.workspaceId},
      json_object(
        'monitorId', ${monitor.id},
        'notificationId', ${notification.id},
        'incidentId', (SELECT id FROM ${monitorIncidentTable}
          WHERE ${monitorIncidentTable.monitorId} = ${monitor.id}
            AND ${monitorIncidentTable.resolvedAt} IS NULL
          ORDER BY id DESC LIMIT 1),
        'provider', ${notification.provider},
        'eventType', ${EVENT_TYPE[input.status]},
        'fromStatus', ${monitor.status},
        'toStatus', ${input.status},
        'cronTimestamp', ${input.cronTimestamp},
        'regions', json(${JSON.stringify(payload.regions)}),
        'statusCode', ${payload.statusCode ?? null},
        'message', ${payload.message ?? null},
        'latency', ${payload.latency ?? null}),
      'pending',
      unixepoch(), unixepoch() + ${input.deadlineSeconds}, unixepoch()
    FROM ${monitor}
    JOIN ${notificationsToMonitors}
      ON ${notificationsToMonitors.monitorId} = ${monitor.id}
    JOIN ${notification}
      ON ${notification.id} = ${notificationsToMonitors.notificationId}
    WHERE ${monitor.id} = ${input.monitorId}
      AND ${monitor.status} <> ${input.status}
      AND ${guard}
    ON CONFLICT (dedup_key) DO NOTHING
    RETURNING id,
      json_extract(payload, '$.notificationId') AS notification_id,
      json_extract(payload, '$.incidentId') AS incident_id,
      json_extract(payload, '$.provider') AS provider
  `);
}

function casStatement(input: TransitionInput, guard: SQL) {
  return db.all<{ id: number }>(sql`
    UPDATE ${monitor}
    SET status = ${input.status}, updated_at = unixepoch()
    WHERE ${monitor.id} = ${input.monitorId}
      AND ${monitor.status} <> ${input.status}
      AND ${guard}
    RETURNING id
  `);
}

/**
 * Writes the region status and, only when that changed something, evaluates the
 * monitor transition as one atomic batch. An outbox row exists iff the
 * compare-and-swap matched, so a notification is owed exactly once. The audit
 * row of an opened or auto-resolved incident is part of that batch.
 */
export async function applyStatusTransition(
  input: TransitionInput,
): Promise<TransitionResult> {
  const changed = await withBusyRetry(() =>
    db.all<{ region: string }>(sql`
      INSERT INTO ${monitorStatusTable}
        (monitor_id, region, status, cron_timestamp, updated_at)
      -- a result queued before a pause or delete must not outlive the reset
      SELECT ${monitor.id}, ${input.region}, ${input.status}, ${input.cronTimestamp}, unixepoch()
      FROM ${monitor}
      WHERE ${monitor.id} = ${input.monitorId}
        AND ${monitor.active} = 1
        AND ${monitor.deletedAt} IS NULL
        -- nor may one for a region the monitor has since dropped bring its row back
        AND (${csvRegionMemberSql(sql`${input.region}`)}
          OR (${monitor.jobType} = 'heartbeat' AND ${input.region} = ${HEARTBEAT_REGION}))
      ON CONFLICT (monitor_id, region) DO UPDATE
        SET status = excluded.status,
            cron_timestamp = excluded.cron_timestamp,
            updated_at = unixepoch()
        WHERE ${monitorStatusTable.status} <> excluded.status
          AND excluded.cron_timestamp > ${monitorStatusTable.cronTimestamp}
      RETURNING region
    `),
  );

  if (changed.length === 0) return { kind: "unchanged" };

  return evaluateTransition(input);
}

/**
 * The transition half, without the region write. Exported as the repair entry
 * point: the region write and this evaluation are separate transactions, so a
 * crash or a failed batch between them leaves `monitor.status` behind, and the
 * fast path means replaying the same check will not re-evaluate it.
 *
 * Writes directly in one `db.batch()` on purpose: a `packages/services` verb
 * would load a workspace into a `ServiceContext` on every check. Other jobs go
 * through `createMonitorIncident` / `autoResolveMonitorIncidents`.
 */
export async function evaluateTransition(
  input: TransitionInput,
): Promise<TransitionResult> {
  const [monitorRows, statusRows] = await withBusyRetry(() =>
    db.batch([
      db.select().from(monitor).where(eq(monitor.id, input.monitorId)),
      db
        .select({ region: monitorStatusTable.region })
        .from(monitorStatusTable)
        .where(
          and(
            eq(monitorStatusTable.monitorId, input.monitorId),
            eq(monitorStatusTable.status, input.status),
          ),
        ),
    ]),
  );

  const parsed = selectMonitorSchema.safeParse(monitorRows[0]);
  if (!parsed.success) return { kind: "monitor-missing" };

  const regions = statusRegions(parsed.data);
  const regionsJson = JSON.stringify(regions);
  const regionCount = regions.length;
  const configuredRegions = new Set<string>(regions);
  const affectedRegions = statusRows
    .map((row) => row.region)
    .filter((region) => configuredRegions.has(region));

  const payload: NotificationOutboxPayload = {
    regions: affectedRegions,
    statusCode: input.statusCode,
    message: input.message,
    latency: input.latency,
  };

  // a result queued before a pause or delete must not reopen the outage
  const quorum = sql`(${quorumGuardSql({
    toStatus: input.status,
    regionsJson,
    regionCount,
  })} AND ${monitor.active} = 1 AND ${monitor.deletedAt} IS NULL)`;
  // rechecked in the batch: a window can start after the caller's maintenance
  // read. Recoveries are never held back.
  const guard =
    input.status === "active"
      ? quorum
      : sql`(${quorum} AND NOT ${monitorInWindow(
          db,
          new Date(input.observedAt ?? input.cronTimestamp),
        )})`;
  const journal = journalStatement(input, regionsJson, regionCount, guard);
  const outboxTarget = outboxTargetOf(parsed.data.workspaceId);
  const outbox =
    outboxTarget === "generic"
      ? genericOutboxStatement(input, payload, guard)
      : outboxStatement(input, payload, guard);
  const cas = casStatement(input, guard);

  let journalRows: JournalRow[];
  let outboxRows: OutboxInsertRow[];
  let incidentRows: IncidentRow[] = [];

  // All three statuses enqueue notifications; only the incident statement moves.
  // The outbox row reads incident_id by subquery, so it must run after the
  // incident is created but before an existing one is resolved. The audit
  // statement sits right next to its incident statement.
  if (input.status === "error") {
    const [journalResult, incidentResult, , outboxResult] = await withBusyRetry(
      () =>
        db.batch([
          journal,
          createIncidentStatement(input, guard),
          createAuditStatement(input),
          outbox,
          cas,
        ]),
    );
    journalRows = journalResult;
    outboxRows = outboxResult;
    incidentRows = incidentResult;
  } else {
    const [journalResult, outboxResult, , incidentResult] = await withBusyRetry(
      () =>
        db.batch([
          journal,
          outbox,
          resolveAuditStatement(input, guard),
          resolveIncidentStatement(input, guard),
          cas,
        ]),
    );
    journalRows = journalResult;
    outboxRows = outboxResult;
    incidentRows = incidentResult;
  }

  const incidentIds = incidentRows.map((row) => row.id);
  const incidentCreatedId =
    input.status === "error" ? (incidentIds[0] ?? null) : null;
  const incidentResolvedIds = input.status === "error" ? [] : incidentIds;

  // Published here rather than in the route so drift repair keeps the trail too.
  await publishIncidentEvents(input, incidentIds);

  return {
    kind: "evaluated",
    transitioned: (journalRows[0]?.transitioned ?? 0) === 1,
    quorumCount: journalRows[0]?.quorum_count ?? 0,
    regionCount,
    affectedRegions,
    outboxTarget,
    outboxRows: outboxRows.map((row) => ({
      id: row.id,
      notificationId: row.notification_id,
      provider: row.provider,
    })),
    incidentId: outboxRows[0]?.incident_id ?? null,
    incidentCreatedId,
    incidentResolvedIds,
  };
}

async function publishIncidentEvents(
  input: TransitionInput,
  incidentIds: number[],
): Promise<void> {
  const created = input.status === "error";
  const targets = [{ id: String(input.monitorId), type: "monitor" as const }];

  // Best-effort: the incident is already committed, and failing here would make
  // Cloud Tasks retry a transition that has landed.
  try {
    await Promise.all(
      incidentIds.map((incidentId) =>
        checkerAudit.publishAuditLog({
          id: `monitor:${input.monitorId}`,
          action: created ? "incident.created" : "incident.resolved",
          targets,
          metadata: {
            cronTimestamp: input.cronTimestamp,
            incidentId,
          },
        }),
      ),
    );
  } catch (error) {
    logger.warn("Failed to publish incident audit log", {
      monitor_id: input.monitorId,
      error_message: error instanceof Error ? error.message : String(error),
    });
  }
}
