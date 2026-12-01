/** @jsxRuntime automatic @jsxImportSource react */

import { Actions } from "./_components/actions";
import { Footer } from "./_components/footer";
import { Heading } from "./_components/heading";
import { KeyValue } from "./_components/key-value";
import { Layout } from "./_components/layout";
import { Signature } from "./_components/signature";

export interface SlaMonthReportProps {
  pageTitle: string;
  /** YYYY-MM */
  month: string;
  policyName: string;
  /** thousandths of a percent */
  target: number;
  /** floored to three decimals */
  percentage: number;
  downtimeMs: number;
  met: boolean;
  /** the period's report in the dashboard */
  href: string;
  /** sent on the 10th while the report is still unpublished */
  reminder?: boolean;
}

export const slaPeriodLabel = (month: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));

export function formatSlaDowntime(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes === 0) return ms > 0 ? "under 1 min" : "none";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : `${h} h ${m} min`;
}

export function slaMonthReportSubject(props: SlaMonthReportProps): string {
  return `${props.reminder ? "Reminder: " : ""}${props.pageTitle}, ${slaPeriodLabel(props.month)}: ${props.percentage}% against ${props.target / 1000}%, ${props.met ? "met" : "missed"}`;
}

const SlaMonthReportEmail = (props: SlaMonthReportProps) => (
  <Layout
    preview={`${props.percentage}% against a target of ${props.target / 1000}%.`}
    pill={
      props.met
        ? { tone: "success", label: "Target met" }
        : { tone: "danger", label: "Target missed" }
    }
    footer={
      <Footer reason="You receive this because you own a workspace with an SLA policy on a status page." />
    }
  >
    <Heading title={`${props.pageTitle}: ${slaPeriodLabel(props.month)}`}>
      {props.reminder
        ? "The report for this month is not published yet. "
        : "The month is closed and its report is ready to review. "}
      Check the figures, add your notes and publish it to send it out. This is
      the combined availability of the page: the time any of its components was
      down, with excused outages counted as up.
    </Heading>
    <KeyValue
      rows={[
        { label: "Availability", value: `${props.percentage}%`, bold: true },
        {
          label: "Target",
          value: `${props.target / 1000}%`,
          hint: props.policyName,
        },
        { label: "Downtime", value: formatSlaDowntime(props.downtimeMs) },
      ]}
    />
    <Actions primary={{ label: "Review the report", href: props.href }} />
    <Signature />
  </Layout>
);

SlaMonthReportEmail.PreviewProps = {
  pageTitle: "Acme",
  month: "2026-11",
  policyName: "Enterprise 99.5%",
  target: 99_500,
  percentage: 99.71,
  downtimeMs: 2 * 3_600_000 + 5 * 60_000,
  met: true,
  href: "https://app.openstatus.dev/status-pages/1/history?month=2026-11",
} satisfies SlaMonthReportProps;

export default SlaMonthReportEmail;
