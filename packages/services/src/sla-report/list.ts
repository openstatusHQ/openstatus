import { and, db as defaultDb, desc, eq, isNull } from "@openstatus/db";
import { slaReport } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { type SlaReportFigures, computeSlaReport } from "./compute";
import { type SlaReport, parseReport, publishedOf } from "./internal";
import { GetSlaReportInput, ListSlaReportsInput } from "./schemas";

/** Every draft and publication of a page, newest period first. */
export async function listSlaReports(args: {
  ctx: ServiceContext;
  input: ListSlaReportsInput;
}): Promise<SlaReport[]> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const input = ListSlaReportsInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const rows = await db
    .select()
    .from(slaReport)
    .where(
      and(
        eq(slaReport.workspaceId, ctx.workspace.id),
        eq(slaReport.type, input.type),
        eq(slaReport.entityId, input.entityId),
      ),
    )
    .orderBy(
      desc(slaReport.period),
      desc(slaReport.publishedAt),
      desc(slaReport.id),
    )
    .all();
  return rows.map(parseReport);
}

export type SlaReportPeriod = {
  /** the figures as they stand now; what publishing would freeze */
  live: SlaReportFigures;
  draft: SlaReport | null;
  /** newest first */
  published: SlaReport[];
};

/** One period: its live figures, its draft and its publications. */
export async function getSlaReport(args: {
  ctx: ServiceContext;
  input: GetSlaReportInput;
  now?: Date;
}): Promise<SlaReportPeriod> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const input = GetSlaReportInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const subject = { workspaceId: ctx.workspace.id, ...input };
  const live = await computeSlaReport({ db, ...subject, now: args.now });
  const draft = await db
    .select()
    .from(slaReport)
    .where(
      and(
        eq(slaReport.workspaceId, subject.workspaceId),
        eq(slaReport.type, subject.type),
        eq(slaReport.entityId, subject.entityId),
        eq(slaReport.period, subject.period),
        isNull(slaReport.publishedAt),
      ),
    )
    .get();
  const published = await publishedOf(db, subject);
  return {
    live,
    draft: draft ? parseReport(draft) : null,
    published: published.map(parseReport),
  };
}
