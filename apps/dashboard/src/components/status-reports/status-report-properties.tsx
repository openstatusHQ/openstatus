"use client";

import type { RouterOutputs } from "@openstatus/api";
import { peakImpactsFromUpdates } from "@openstatus/db/src/schema/page_components/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";

import { StatusDot } from "@/components/common/status/dot";
import { DetailMetaTime } from "@/components/content/detail/detail";
import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyList } from "@/components/content/detail/property-list";
import { Notifications } from "@/components/status-pages/notifications";
import { toGroupNameLookup } from "@/data/page-components.client";
import {
  impactDisplay,
  statusVariants,
} from "@/data/status-report-updates.client";
import { reportStartedAt } from "@/data/status-reports.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { useTRPC } from "@/lib/trpc/client";

type StatusReport = NonNullable<RouterOutputs["statusReport"]["get"]>;

/** The line's summary of an affected-components list: the names up to two, else the count. */
export function affectedSummary(components: { name: string }[]) {
  if (components.length === 0) return "None";
  if (components.length <= 2) return components.map((c) => c.name).join(", ");
  return String(components.length);
}

/** Read-only: status and impact change through the composer. */
export function StatusReportProperties({
  report,
  pageId,
  page,
  publicUrl,
}: {
  report: StatusReport;
  pageId: number;
  page:
    | {
        pageComponents: { id: number; name: string; groupId?: number | null }[];
        pageComponentGroups: { id: number; name: string }[];
      }
    | undefined;
  publicUrl: string;
}) {
  const trpc = useTRPC();
  const { data: incident } = useQuery(
    trpc.incident.forStatusReport.queryOptions({
      statusReportId: report.id,
    }),
  );
  // the timezone is browser-local
  const hydrated = useHydrated();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const latest = report.updates.reduce<Date | null>(
    (max, u) => (max === null || u.date > max ? u.date : max),
    null,
  );
  // peak, not current: a resolved report would always read operational
  const peakImpacts = peakImpactsFromUpdates(report.updates);
  const groupOf = toGroupNameLookup(
    page?.pageComponents ?? [],
    page?.pageComponentGroups ?? [],
  );
  const components = report.pageComponents;

  return (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          icon={<StatusDot variant={statusVariants[report.status]} />}
        >
          <Text transform="capitalize">{report.status}</Text>
        </PropertyItem>
        <PropertyItem label="Opened">
          <DetailMetaTime date={reportStartedAt(report)} />
        </PropertyItem>
        {latest ? (
          <PropertyItem label="Last update" inline="hide">
            <DetailMetaTime date={latest} />
          </PropertyItem>
        ) : null}
        {/* the Updates heading already counts them */}
        <PropertyItem label="Updates" inline="hide" tabular>
          {String(report.updates.length)}
        </PropertyItem>
        {incident ? (
          <PropertyItem label="Incident" href={`/incidents/${incident.id}`}>
            {incident.title}
          </PropertyItem>
        ) : (
          <PropertyItem label="Incident" muted>
            None
          </PropertyItem>
        )}
        <PropertyItem
          label="Status page"
          inline="hide"
          href={publicUrl}
          external
        >
          {report.page.title}
        </PropertyItem>
        <PropertyItem label="Timezone" inline="hide" pending={!hydrated}>
          {timezone}
        </PropertyItem>
      </PropertySection>
      <PropertySection
        label="Affected components"
        count={components.length}
        summary={affectedSummary(components)}
        muted={components.length === 0}
        note={
          report.status === "resolved"
            ? undefined
            : "Peak impact so far. Change the current impact in the composer."
        }
      >
        <PropertyList>
          {components.length === 0 ? (
            <PropertyItem label="Components" muted>
              No components
            </PropertyItem>
          ) : null}
          {components.map((component) => {
            const impact = impactDisplay(peakImpacts.get(component.id));
            const group = groupOf.get(component.id);
            return (
              <PropertyItem
                key={component.id}
                label={impact.short}
                icon={<StatusDot variant={impact.variant} />}
              >
                {group ? `${component.name} · ${group}` : component.name}
              </PropertyItem>
            );
          })}
        </PropertyList>
      </PropertySection>
      <Notifications pageId={pageId} />
    </>
  );
}
