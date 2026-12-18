"use client";

import type { RouterOutputs } from "@openstatus/api";
import {
  type IncidentStatus,
  incidentAwaitsAcknowledgement,
} from "@openstatus/db/src/schema/incidents/constants";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  DetailHeader,
  DetailMain,
  DetailSection,
  DetailSectionCount,
  DetailSectionTitle,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
} from "@/components/content/detail/properties";
import { Timeline } from "@/components/content/detail/timeline";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
import { IncidentAcknowledgeButton } from "@/components/incidents/incident-acknowledge-button";
import {
  IncidentActions,
  hasIncidentActions,
} from "@/components/incidents/incident-actions";
import { useIncidentCommunication } from "@/components/incidents/incident-communication";
import { IncidentComposer } from "@/components/incidents/incident-composer";
import { IncidentHeading } from "@/components/incidents/incident-heading";
import { IncidentPostmortem } from "@/components/incidents/incident-postmortem";
import { useIncidentProperties } from "@/components/incidents/incident-properties";
import { IncidentTimelineItem } from "@/components/incidents/incident-timeline";
import { ResolveReportDialog } from "@/components/incidents/resolve-report-dialog";
import { useTRPC } from "@/lib/trpc/client";

type Incident = NonNullable<RouterOutputs["incident"]["get"]>;
type Postmortem = RouterOutputs["incident"]["getPostmortem"];

export function Client({
  id,
  initialPostmortem,
}: {
  id: number;
  initialPostmortem?: Postmortem;
}) {
  const trpc = useTRPC();
  const { data: incident } = useQuery(trpc.incident.get.queryOptions({ id }));

  if (!incident) return null;
  return (
    <IncidentDetail incident={incident} initialPostmortem={initialPostmortem} />
  );
}

function IncidentDetail({
  incident,
  initialPostmortem,
}: {
  incident: Incident;
  initialPostmortem?: Postmortem;
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: events } = useQuery(
    trpc.incident.listEvents.queryOptions({ id: incident.id }),
  );
  const [followUp, setFollowUp] = useState<{ note: string } | null>(null);

  const canNotify = workspace?.limits["status-subscribers"] === true;
  const report = incident.statusReport;
  const closed = incident.closedAt !== null;
  const onStatusChanged = (status: IncidentStatus, note: string) => {
    if (
      (status === "resolved" || status === "canceled") &&
      report &&
      report.status !== "resolved"
    ) {
      setFollowUp({
        note:
          note ||
          (status === "resolved"
            ? "This incident has been resolved."
            : "This was a false alarm. Everything is operating normally."),
      });
    }
  };
  const properties = useIncidentProperties({
    incident,
    lastUpdateAt: events?.[0]?.createdAt,
    onStatusChanged,
  });
  const communication = useIncidentCommunication({ incident });
  const defs = (
    <>
      {properties.defs}
      {communication.defs}
    </>
  );

  const resolved = incident.status === "resolved";
  const awaitsAcknowledgement = incidentAwaitsAcknowledgement(incident);
  const timeline = (
    <DetailSection id="activity">
      <DetailSectionTitle variant="heading">
        Activity
        {events ? (
          <DetailSectionCount>{events.length}</DetailSectionCount>
        ) : null}
      </DetailSectionTitle>
      <Timeline>
        {closed ? null : (
          <IncidentComposer
            incident={incident}
            onStatusChanged={onStatusChanged}
          />
        )}
        {events?.map((event) => (
          <IncidentTimelineItem
            key={event.id}
            event={event}
            incident={incident}
          />
        ))}
      </Timeline>
    </DetailSection>
  );
  const postmortem = (
    <DetailSection id="postmortem">
      <DetailSectionTitle variant="heading">Postmortem</DetailSectionTitle>
      <IncidentPostmortem
        incident={incident}
        initialPostmortem={initialPostmortem}
        agentAllowed={workspace?.limits["slack-agent"] === true}
      />
    </DetailSection>
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <IncidentHeading
            incident={incident}
            actions={
              awaitsAcknowledgement || hasIncidentActions(incident) ? (
                <>
                  {awaitsAcknowledgement ? (
                    <IncidentAcknowledgeButton incidentId={incident.id} />
                  ) : null}
                  {hasIncidentActions(incident) ? (
                    <IncidentActions incident={incident} />
                  ) : null}
                </>
              ) : null
            }
          />
          <PropertiesInline>{defs}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          {/* Resolved incidents lead with the postmortem; open ones with the
              timeline. A canceled one is a false alarm: no postmortem. */}
          {resolved ? postmortem : timeline}
          {resolved ? timeline : null}
          {resolved || incident.status === "canceled" ? null : postmortem}
        </DetailMain>
      </SectionGroup>
      <AppPanel view="incident" kind="detail" title="Properties">
        <PropertiesPanel>{defs}</PropertiesPanel>
      </AppPanel>
      {/* outside SectionGroup: a dialog's unportaled parts would take its gap */}
      {properties.dialogs}
      {communication.dialogs}
      {report ? (
        <ResolveReportDialog
          report={report}
          canNotify={canNotify}
          defaultMessage={followUp?.note ?? ""}
          open={followUp !== null}
          onOpenChange={(open) => {
            if (!open) setFollowUp(null);
          }}
        />
      ) : null}
    </>
  );
}
