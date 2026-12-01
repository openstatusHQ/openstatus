import { getLogger } from "@logtape/logtape";
import { sendSlaMonthReport } from "@openstatus/emails";
import { resolveDashboardUrl } from "@openstatus/services/incident";
import { listPageSlaMonthReports } from "@openstatus/services/sla-policy";

import { env } from "../env";

const logger = getLogger(["workflow", "sla-month-report"]);

/**
 * Tells the workspace owners that last month's SLA report is ready to review.
 * As a reminder, only for the pages whose report is still unpublished.
 */
export async function runSlaMonthReportTick(
  opts: { reminder?: boolean; now?: Date } = {},
) {
  const dashboardUrl = resolveDashboardUrl({
    override: env().DASHBOARD_URL,
    nodeEnv: env().NODE_ENV,
  });
  const all = await listPageSlaMonthReports({ now: opts.now });
  const reports = opts.reminder ? all.filter((r) => !r.published) : all;
  let failed = 0;
  for (const report of reports) {
    const { workspaceId: _, published: __, pageId, ...props } = report;
    try {
      await sendSlaMonthReport({
        ...props,
        pageId,
        reminder: opts.reminder,
        href: `${dashboardUrl}/status-pages/${pageId}/reports/${props.month}`,
      });
    } catch (error) {
      failed++;
      logger.error("SLA month report failed for page {pageId}", {
        pageId,
        error_name: error instanceof Error ? error.name : typeof error,
      });
    }
  }
  return { sent: reports.length - failed, failed };
}
