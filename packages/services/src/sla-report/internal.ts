import { and, desc, eq, isNotNull } from "@openstatus/db";
import { slaReport } from "@openstatus/db/src/schema";
import {
  type SlaReportSnapshot,
  slaReportSnapshotSchema,
} from "@openstatus/db/src/schema/sla_reports/validation";

import type { DB } from "../context";
import { ConflictError, NotFoundError } from "../errors";

export type SlaReportRow = typeof slaReport.$inferSelect;
export type SlaReport = Omit<SlaReportRow, "snapshot"> & {
  /** null while the report is a draft */
  snapshot: SlaReportSnapshot | null;
};

export function parseReport(row: SlaReportRow): SlaReport {
  return {
    ...row,
    snapshot: row.snapshot ? slaReportSnapshotSchema.parse(row.snapshot) : null,
  };
}

export async function getSlaReportInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const row = await args.tx
    .select()
    .from(slaReport)
    .where(
      and(
        eq(slaReport.id, args.id),
        eq(slaReport.workspaceId, args.workspaceId),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("sla_report", args.id);
  return row;
}

/** A published report is a record: only a draft can be changed or deleted. */
export async function getDraftInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const row = await getSlaReportInWorkspace(args);
  if (row.publishedAt) {
    throw new ConflictError(
      "A published report cannot be changed. Start a new version instead.",
    );
  }
  return row;
}

/** Publications of one period, newest first. */
export function publishedOf(
  db: DB,
  subject: Pick<SlaReportRow, "workspaceId" | "type" | "entityId" | "period">,
) {
  return db
    .select()
    .from(slaReport)
    .where(
      and(
        eq(slaReport.workspaceId, subject.workspaceId),
        eq(slaReport.type, subject.type),
        eq(slaReport.entityId, subject.entityId),
        eq(slaReport.period, subject.period),
        isNotNull(slaReport.publishedAt),
      ),
    )
    .orderBy(desc(slaReport.publishedAt), desc(slaReport.id))
    .all();
}
