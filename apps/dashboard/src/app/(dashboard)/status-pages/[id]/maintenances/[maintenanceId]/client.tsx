"use client";

import type { RouterOutputs } from "@openstatus/api";
import { useQuery } from "@tanstack/react-query";

import {
  DetailActions,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailSection,
  DetailSectionCount,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
} from "@/components/content/detail/properties";
import { Timeline } from "@/components/content/detail/timeline";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
import { MaintenanceActions } from "@/components/maintenances/maintenance-actions";
import {
  MaintenanceProperties,
  useMaintenanceProperties,
} from "@/components/maintenances/maintenance-properties";
import { MaintenanceUpdateComposer } from "@/components/maintenances/maintenance-update-composer";
import {
  MaintenanceScheduledTimelineItem,
  MaintenanceUpdateTimelineItem,
} from "@/components/maintenances/maintenance-update-timeline";
import { useMaintenanceStatus } from "@/components/maintenances/use-maintenance-status";
import { useUpdateMaintenance } from "@/components/maintenances/use-update-maintenance";
import { getPageUrl } from "@/data/status-pages.client";
import { useTRPC } from "@/lib/trpc/client";

type Maintenance = NonNullable<RouterOutputs["maintenance"]["get"]>;
type Page = NonNullable<RouterOutputs["page"]["get"]>;

export function Client({
  id,
  pageId,
  initialMaintenance,
}: {
  id: number;
  pageId: number;
  initialMaintenance: Maintenance;
}) {
  const trpc = useTRPC();
  // The client can hold this query without data at hydration: seed it, or
  // server and client disagree.
  const { data: maintenance } = useQuery(
    trpc.maintenance.get.queryOptions(
      { id },
      { initialData: initialMaintenance },
    ),
  );
  const { data: page } = useQuery(trpc.page.get.queryOptions({ id: pageId }));

  if (!maintenance || !page) return null;

  return <MaintenanceDetail maintenance={maintenance} page={page} />;
}

function MaintenanceDetail({
  maintenance,
  page,
}: {
  maintenance: Maintenance;
  page: Page;
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const rename = useUpdateMaintenance(maintenance.id);
  const status = useMaintenanceStatus(maintenance);
  const state = useMaintenanceProperties(maintenance);

  const publicUrl = `${getPageUrl(page)}/events/maintenance/${maintenance.id}`;
  const canNotify = workspace?.limits["status-subscribers"] === true;
  // service returns updates newest first
  const updates = maintenance.updates;

  const properties = (
    <MaintenanceProperties
      maintenance={maintenance}
      page={page}
      status={status}
      publicUrl={publicUrl}
      state={state}
    />
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <DetailTitleRow>
            <DetailTitle>
              <DetailInput
                aria-label="Title"
                required
                maxLength={256}
                disabled={rename.isPending}
                value={maintenance.title}
                onCommit={(title) => rename.update({ title })}
              />
            </DetailTitle>
            <DetailActions>
              <MaintenanceActions
                maintenance={maintenance}
                publicUrl={publicUrl}
              />
            </DetailActions>
          </DetailTitleRow>
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          <DetailSection>
            <DetailSectionTitle variant="heading">
              Updates
              <DetailSectionCount>{updates.length}</DetailSectionCount>
            </DetailSectionTitle>
            <Timeline>
              <MaintenanceUpdateComposer
                maintenance={maintenance}
                canNotify={canNotify}
              />
              {updates.map((update, i) => (
                <MaintenanceUpdateTimelineItem
                  key={update.id}
                  maintenance={maintenance}
                  update={update}
                  index={updates.length - i}
                />
              ))}
              <MaintenanceScheduledTimelineItem maintenance={maintenance} />
            </Timeline>
          </DetailSection>
        </DetailMain>
      </SectionGroup>
      <AppPanel view="maintenance" kind="detail" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
    </>
  );
}
