import {
  and,
  db as defaultDb,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
} from "@openstatus/db";
import { page, slaPolicy, slaReport } from "@openstatus/db/src/schema";

import type { DB } from "../context";
import { isFeatureEnabled } from "../features";
import { monthRange } from "../frozen-uptime/compute";
import { canonicalTimeZone, monthOf } from "../frozen-uptime/months";
import { findPageTreeById } from "../public-status-page/internal";
import { listWorkspaceOwners } from "../workspace/list";
import { pageSlaForRange } from "./page-range";

export type PageSlaMonthReport = {
  workspaceId: number;
  pageId: number;
  pageTitle: string;
  /** YYYY-MM, in the page's time zone */
  month: string;
  policyName: string;
  /** thousandths of a percent */
  target: number;
  percentage: number;
  downtimeMs: number;
  met: boolean;
  /** an SLA report for the month has been published */
  published: boolean;
  /** workspace owners */
  to: string[];
};

/**
 * The closed calendar month before `now`, for every page a policy applies to.
 * A system job without a workspace context: it reads across workspaces and
 * skips those without the feature.
 */
export async function listPageSlaMonthReports(
  args: { now?: Date; db?: DB } = {},
): Promise<PageSlaMonthReport[]> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const policies = await db
    .select()
    .from(slaPolicy)
    .where(eq(slaPolicy.type, "page"))
    .all();

  const reports: PageSlaMonthReport[] = [];
  const workspaceIds = [...new Set(policies.map((p) => p.workspaceId))];
  for (const workspaceId of workspaceIds) {
    if (!isFeatureEnabled({ id: workspaceId }, "sla-policy")) continue;
    const own = policies.filter((p) => p.workspaceId === workspaceId);
    const fallback = own.find((p) => p.isDefault);
    const pages = await db
      .select({ id: page.id, slaPolicyId: page.slaPolicyId })
      .from(page)
      .where(
        and(
          eq(page.workspaceId, workspaceId),
          or(
            inArray(
              page.slaPolicyId,
              own.map((p) => p.id),
            ),
            fallback ? isNull(page.slaPolicyId) : undefined,
          ),
        ),
      )
      .all();
    if (pages.length === 0) continue;

    const owners = await listWorkspaceOwners({ input: { workspaceId }, db });
    const to = owners.flatMap((o) => (o.email ? [o.email] : []));
    if (to.length === 0) continue;

    for (const { id, slaPolicyId } of pages) {
      const policy = own.find((p) => p.id === slaPolicyId) ?? fallback;
      const tree = await findPageTreeById(db, id);
      if (!policy || !tree) continue;
      const timeZone = canonicalTimeZone(tree.defaultTimezone) ?? "UTC";
      const current = monthRange(monthOf(now, timeZone), timeZone);
      const previous = monthOf(current.start - 1, timeZone);
      const month = pageSlaForRange(tree, policy, {
        ...monthRange(previous, timeZone),
        now: now.getTime(),
      });
      if (!month) continue;
      const published = await db
        .select({ id: slaReport.id })
        .from(slaReport)
        .where(
          and(
            eq(slaReport.type, "page"),
            eq(slaReport.entityId, id),
            eq(slaReport.period, previous.slice(0, 7)),
            isNotNull(slaReport.publishedAt),
          ),
        )
        .get();
      reports.push({
        workspaceId,
        pageId: id,
        pageTitle: tree.title,
        month: previous.slice(0, 7),
        policyName: policy.name,
        target: policy.target,
        percentage: month.percentage,
        downtimeMs: month.downtimeMs,
        met: month.met,
        published: published !== undefined,
        to,
      });
    }
  }
  return reports;
}
