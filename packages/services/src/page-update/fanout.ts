import { db as defaultDb, eq, sql } from "@openstatus/db";
import {
  maintenanceUpdate,
  outboxDeadLetter,
  pageSubscriber,
  pageSubscriberToPageComponent,
  statusReportUpdate,
} from "@openstatus/db/src/schema";

import type { DB } from "../context";
import {
  type PageUpdateType,
  pageUpdateEmail,
  pageUpdateSlack,
  pageUpdateSubjectKey,
  pageUpdateWebhook,
} from "./kinds";

// The delivery kind of each subscriber channel. A channel missing here gets no
// row, so a new channel type is opt-in.
const deliveryKinds = {
  email: pageUpdateEmail,
  webhook: pageUpdateWebhook,
  slack: pageUpdateSlack,
} as const;

const laneByKind = new Map<string, string>(
  Object.values(deliveryKinds).map((k) => [k.kind, k.lane]),
);

export type FanOutResult =
  | {
      status: "gone";
      /** `update_gone`: the id now belongs to another update. */
      reason: "update_not_found" | "update_gone" | "page_not_found";
    }
  | {
      status: "done";
      /** Delivery rows written by this run; 0 on a re-run. */
      inserted: number;
      /** Lanes that got at least one new row. */
      lanes: string[];
    };

type FanOutTarget = {
  subjectKey: string;
  pageId: number;
  workspaceId: number | null;
  componentIds: number[];
};

async function resolveTarget(
  db: DB,
  type: PageUpdateType,
  updateId: number,
): Promise<FanOutTarget | FanOutResult> {
  const pageColumns = { columns: { id: true, workspaceId: true } } as const;

  if (type === "status_report_update") {
    const update = await db.query.statusReportUpdate.findFirst({
      where: eq(statusReportUpdate.id, updateId),
      columns: { id: true, createdAt: true },
      with: {
        statusReport: {
          columns: { workspaceId: true },
          with: {
            page: pageColumns,
            statusReportsToPageComponents: {
              columns: { pageComponentId: true },
            },
          },
        },
      },
    });
    if (!update?.statusReport) {
      return { status: "gone", reason: "update_not_found" };
    }
    const { page, workspaceId } = update.statusReport;
    if (!page) return { status: "gone", reason: "page_not_found" };
    return {
      subjectKey: pageUpdateSubjectKey(type, update.id, update.createdAt),
      pageId: page.id,
      workspaceId: workspaceId ?? page.workspaceId,
      componentIds: update.statusReport.statusReportsToPageComponents.map(
        (c) => c.pageComponentId,
      ),
    };
  }

  const update = await db.query.maintenanceUpdate.findFirst({
    where: eq(maintenanceUpdate.id, updateId),
    columns: { id: true, createdAt: true },
    with: {
      maintenance: {
        columns: { workspaceId: true },
        with: {
          page: pageColumns,
          maintenancesToPageComponents: {
            columns: { pageComponentId: true },
          },
        },
      },
    },
  });
  if (!update?.maintenance) {
    return { status: "gone", reason: "update_not_found" };
  }
  const { page, workspaceId } = update.maintenance;
  if (!page) return { status: "gone", reason: "page_not_found" };
  return {
    subjectKey: pageUpdateSubjectKey(type, update.id, update.createdAt),
    pageId: page.id,
    workspaceId: workspaceId ?? page.workspaceId,
    componentIds: update.maintenance.maintenancesToPageComponents.map(
      (c) => c.pageComponentId,
    ),
  };
}

/**
 * One `INSERT … SELECT` per id-range slice, so Turso's single writer is held for
 * one slice at most; dedup keys make a re-run skip written slices. Payloads hold
 * ids only. A dead-lettered recipient is not written again.
 */
export async function fanOutPageUpdate(args: {
  type: PageUpdateType;
  updateId: number;
  subjectKey: string;
  sliceSize?: number;
  /** Defaults to the primary client. */
  db?: DB;
  /** Checked before each slice; an abort throws and leaves the rest unwritten. */
  signal?: AbortSignal;
}): Promise<FanOutResult> {
  const { type, updateId, sliceSize = 1000 } = args;
  const db = args.db ?? defaultDb;
  if (!Number.isInteger(sliceSize) || sliceSize < 1) {
    throw new Error(`sliceSize must be a positive integer, got ${sliceSize}`);
  }

  const target = await resolveTarget(db, type, updateId);
  if ("status" in target) return target;
  if (target.subjectKey !== args.subjectKey) {
    return { status: "gone", reason: "update_gone" };
  }
  const { subjectKey } = target;
  const kinds = Object.entries(deliveryKinds);
  const kindSql = sql.join(
    kinds.map(([channel, k]) => sql`WHEN ${channel} THEN ${k.kind}`),
    sql` `,
  );
  const deadlineSql = sql.join(
    kinds.map(
      ([channel, k]) =>
        sql`WHEN ${channel} THEN unixepoch() + ${k.deadlineSeconds}`,
    ),
    sql` `,
  );
  const channelsSql = sql.join(
    kinds.map(([channel]) => sql`${channel}`),
    sql`, `,
  );

  // Whole-page subscribers have no component rows; a component subscriber
  // matches when any of its components is on the update.
  const componentRows = sql`SELECT 1 FROM ${pageSubscriberToPageComponent} WHERE ${pageSubscriberToPageComponent.pageSubscriberId} = ${pageSubscriber.id}`;
  const componentFilter =
    target.componentIds.length > 0
      ? sql`(NOT EXISTS (${componentRows}) OR EXISTS (${componentRows} AND ${pageSubscriberToPageComponent.pageComponentId} IN (${sql.join(
          target.componentIds.map((id) => sql`${id}`),
          sql`, `,
        )})))`
      : sql`NOT EXISTS (${componentRows})`;

  let after = 0;
  let inserted = 0;
  const lanes = new Set<string>();

  for (;;) {
    args.signal?.throwIfAborted();
    // The slice is bounded over every subscriber of the page, matching or
    // not, so each statement does a fixed amount of work.
    const bound = await db.get<{ up_to: number | null; n: number }>(sql`
      SELECT max(id) AS up_to, count(*) AS n FROM (
        SELECT ${pageSubscriber.id} AS id FROM ${pageSubscriber}
        WHERE ${pageSubscriber.pageId} = ${target.pageId}
          AND ${pageSubscriber.id} > ${after}
        ORDER BY ${pageSubscriber.id}
        LIMIT ${sliceSize}
      )
    `);
    if (!bound || bound.up_to === null || Number(bound.n) === 0) break;
    const upTo = Number(bound.up_to);

    const dedupKey = sql`${subjectKey} || ':sub:' || ${pageSubscriber.id}`;
    const written = await db.all<{ kind: string }>(sql`
      INSERT INTO outbox (kind, dedup_key, ordering_key, subject_key,
                          workspace_id, payload, next_attempt_at, deadline_at,
                          created_at)
      SELECT CASE ${pageSubscriber.channelType} ${kindSql} END,
             ${dedupKey},
             'sub:' || ${pageSubscriber.id},
             ${subjectKey},
             ${target.workspaceId},
             json_object('type', ${type}, 'updateId', ${updateId}, 'subscriberId', ${pageSubscriber.id}),
             unixepoch(),
             CASE ${pageSubscriber.channelType} ${deadlineSql} END,
             unixepoch()
      FROM ${pageSubscriber}
      WHERE ${pageSubscriber.pageId} = ${target.pageId}
        AND ${pageSubscriber.id} > ${after}
        AND ${pageSubscriber.id} <= ${upTo}
        AND ${pageSubscriber.acceptedAt} IS NOT NULL
        AND ${pageSubscriber.unsubscribedAt} IS NULL
        AND ${pageSubscriber.channelType} IN (${channelsSql})
        AND ${componentFilter}
        AND NOT EXISTS (SELECT 1 FROM ${outboxDeadLetter} WHERE ${outboxDeadLetter.dedupKey} = ${dedupKey})
      ON CONFLICT (dedup_key) DO NOTHING
      RETURNING kind
    `);
    inserted += written.length;
    for (const row of written) {
      const lane = laneByKind.get(row.kind);
      if (lane) lanes.add(lane);
    }

    if (Number(bound.n) < sliceSize) break;
    after = upTo;
  }

  return { status: "done", inserted, lanes: [...lanes].sort() };
}
