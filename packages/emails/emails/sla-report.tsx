/** @jsxRuntime automatic @jsxImportSource react */

import { Actions } from "./_components/actions";
import { Eyebrow } from "./_components/eyebrow";
import { Footer } from "./_components/footer";
import { formatDateTimeRange } from "./_components/format";
import { Heading } from "./_components/heading";
import { KeyValue, type KeyValueRow } from "./_components/key-value";
import { Layout } from "./_components/layout";
import { Markdown } from "./_components/markdown";
import { formatSlaDowntime, slaPeriodLabel } from "./sla-month-report";

type Span = { from: Date; to: Date };

export interface SlaReportProps {
  /** YYYY-MM */
  period: string;
  version: number;
  entityName: string;
  policyName: string;
  /** thousandths of a percent */
  target: number;
  availability: number;
  downtimeMs: number;
  met: boolean;
  notes: string | null;
  outages: (Span & { component?: string; weight?: number })[];
  excused: (Span & { component?: string; reason: string | null })[];
  maintenances: (Span & { title: string; createdAt: Date })[];
  windows: (Span & { title: string; createdAt: Date })[];
  /** the report in the dashboard */
  href: string;
}

export function slaReportSubject(props: SlaReportProps): string {
  const version = props.version > 1 ? ` (version ${props.version})` : "";
  return `SLA report ${props.entityName}, ${slaPeriodLabel(props.period)}: ${props.availability}% against ${props.target / 1000}%, ${props.met ? "met" : "missed"}${version}`;
}

// a numbered label keeps rows apart when two share a time span
function rows<T extends Span>(
  items: T[],
  value: (item: T) => string | undefined,
): KeyValueRow[] {
  return items.map((item, i) => ({
    label: `${i + 1}. ${formatDateTimeRange(item.from, item.to)}`,
    value:
      value(item) ?? formatSlaDowntime(item.to.getTime() - item.from.getTime()),
  }));
}

const announced = (item: Span & { createdAt: Date }) =>
  `announced ${Math.max(0, Math.round((item.from.getTime() - item.createdAt.getTime()) / 3_600_000))} h ahead`;

function Section({ title, items }: { title: string; items: KeyValueRow[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <Eyebrow items={[title]} />
      <KeyValue rows={items} />
    </>
  );
}

const SlaReportEmail = (props: SlaReportProps) => (
  <Layout
    preview={`${props.availability}% against a target of ${props.target / 1000}%.`}
    pill={
      props.met
        ? { tone: "success", label: "Target met" }
        : { tone: "danger", label: "Target missed" }
    }
    footer={
      <Footer reason="You receive this because a workspace member published this SLA report and chose you as a recipient." />
    }
  >
    <Heading title={`${props.entityName}: ${slaPeriodLabel(props.period)}`}>
      Availability is the time any component was down over the period. Excused
      outages count as up.
    </Heading>
    <KeyValue
      rows={[
        { label: "Availability", value: `${props.availability}%`, bold: true },
        {
          label: "Target",
          value: `${props.target / 1000}%`,
          hint: props.policyName,
        },
        { label: "Downtime", value: formatSlaDowntime(props.downtimeMs) },
        ...(props.version > 1
          ? [{ label: "Version", value: String(props.version) }]
          : []),
      ]}
    />
    {props.notes ? (
      <>
        <Eyebrow items={["Notes"]} />
        <Markdown>{props.notes}</Markdown>
      </>
    ) : null}
    <Section
      title="Counted downtime"
      items={rows(
        props.outages,
        (o) =>
          [
            o.component,
            o.weight !== undefined && o.weight < 1
              ? `counted ${Math.round(o.weight * 100)}%`
              : undefined,
          ]
            .filter(Boolean)
            .join(" · ") || undefined,
      )}
    />
    <Section
      title="Excused outages"
      items={rows(props.excused, (e) =>
        [e.component, e.reason ?? "no reason given"]
          .filter(Boolean)
          .join(" · "),
      )}
    />
    <Section
      title="Announced maintenance"
      items={rows(props.maintenances, (m) => `${m.title} · ${announced(m)}`)}
    />
    <Section
      title="Maintenance windows"
      items={rows(props.windows, (w) => w.title)}
    />
    <Actions primary={{ label: "Open the report", href: props.href }} />
  </Layout>
);

SlaReportEmail.PreviewProps = {
  period: "2026-11",
  version: 1,
  entityName: "Acme",
  policyName: "Enterprise 99.5%",
  target: 99_500,
  availability: 99.412,
  downtimeMs: 4 * 3_600_000 + 14 * 60_000,
  met: false,
  notes:
    "**Cause.** A database failover on 14 November did not complete automatically.\n\n**Corrective actions.**\n- Failover re-tested on 18 November\n- Alert on replication lag added",
  outages: [
    {
      component: "API",
      weight: 1,
      from: new Date("2026-11-14T08:10:00Z"),
      to: new Date("2026-11-14T12:24:00Z"),
    },
  ],
  excused: [
    {
      component: "Dashboard",
      reason: "Planned maintenance",
      from: new Date("2026-11-20T21:00:00Z"),
      to: new Date("2026-11-20T21:40:00Z"),
    },
  ],
  maintenances: [
    {
      title: "Database upgrade",
      createdAt: new Date("2026-11-18T09:00:00Z"),
      from: new Date("2026-11-20T21:00:00Z"),
      to: new Date("2026-11-20T22:00:00Z"),
    },
  ],
  windows: [],
  href: "https://app.openstatus.dev/status-pages/1/reports/2026-11",
} satisfies SlaReportProps;

export default SlaReportEmail;
