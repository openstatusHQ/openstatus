/** @jsxRuntime automatic @jsxImportSource react */

import SlaMonthReportEmail, {
  type SlaMonthReportProps,
  slaMonthReportSubject,
} from "../emails/sla-month-report";
import SlaReportEmail, {
  type SlaReportProps,
  slaReportSubject,
} from "../emails/sla-report";
import { sendEmail } from "./send";

const SYSTEM_FROM = "openstatus <notifications@notifications.openstatus.dev>";
const SUPPORT_EMAIL = "ping@openstatus.dev";

/** One mail per page, month and kind; the key makes a second run that day a no-op. */
export async function sendSlaMonthReport(
  req: SlaMonthReportProps & { to: string[]; pageId: number },
) {
  if (req.to.length === 0) return;
  const { to, pageId, ...props } = req;
  return sendEmail(
    {
      from: SYSTEM_FROM,
      reply_to: SUPPORT_EMAIL,
      to,
      subject: slaMonthReportSubject(props),
      react: <SlaMonthReportEmail {...props} />,
    },
    {
      idempotencyKey: `sla-month-report:${pageId}:${props.month}${props.reminder ? ":reminder" : ""}`,
    },
  );
}

/** The published report, to the workspace members chosen when publishing. */
export async function sendSlaReport(
  req: SlaReportProps & { to: string[]; reportId: number },
) {
  if (req.to.length === 0) return;
  const { to, reportId, ...props } = req;
  return sendEmail(
    {
      from: SYSTEM_FROM,
      reply_to: SUPPORT_EMAIL,
      to,
      subject: slaReportSubject(props),
      react: <SlaReportEmail {...props} />,
    },
    { idempotencyKey: `sla-report:${reportId}` },
  );
}
