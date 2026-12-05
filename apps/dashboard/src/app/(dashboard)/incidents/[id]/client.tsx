"use client";

import {
  type IncidentStatus,
  incidentAwaitsAcknowledgement,
} from "@openstatus/db/src/schema/incidents/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import { personName } from "@openstatus/utils";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceStrict, formatDistanceToNow } from "date-fns";
import { useState } from "react";

import {
  DetailAside,
  DetailContent,
  DetailHeader,
  DetailMain,
  DetailMeta,
  DetailMetaItem,
  DetailMetaTime,
  DetailSection,
  DetailSectionTitle,
  DetailSectionCount,
} from "@/components/content/detail/detail";
import { Timeline } from "@/components/content/detail/timeline";
import { SectionGroup } from "@/components/content/layout/section";
import { IncidentAcknowledgeButton } from "@/components/incidents/incident-acknowledge-button";
import {
  IncidentActions,
  hasIncidentActions,
} from "@/components/incidents/incident-actions";
import { IncidentCommunication } from "@/components/incidents/incident-communication";
import { IncidentComposer } from "@/components/incidents/incident-composer";
import { IncidentHeading } from "@/components/incidents/incident-heading";
import { IncidentPostmortem } from "@/components/incidents/incident-postmortem";
import { IncidentProperties } from "@/components/incidents/incident-properties";
import { IncidentTimelineItem } from "@/components/incidents/incident-timeline";
import { ResolveReportDialog } from "@/components/incidents/resolve-report-dialog";
import { incidentEndedAt } from "@/data/managed-incidents.client";
import { useTRPC } from "@/lib/trpc/client";

export function Client({ id }: { id: number }) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: incident } = useQuery(trpc.incident.get.queryOptions({ id }));
  const { data: events } = useQuery(
    trpc.incident.listEvents.queryOptions({ id }),
  );
  const [followUp, setFollowUp] = useState<{ note: string } | null>(null);

  if (!incident) return null;

  const canNotify = workspace?.limits["status-subscribers"] === true;
  const report = incident.statusReport;
  const closed = incident.closedAt !== null;
  const endedAt = incidentEndedAt(incident);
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
        agentAllowed={workspace?.limits["slack-agent"] === true}
      />
    </DetailSection>
  );

  return (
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
        <DetailMeta>
          <DetailMetaItem>
            Declared by
            <Text tone="foreground">
              {personName(incident.declaredByUser) ?? "System"}
            </Text>
          </DetailMetaItem>
          <DetailMetaItem>
            <DetailMetaTime date={incident.declaredAt}>
              {formatDistanceToNow(incident.declaredAt, { addSuffix: true })}
            </DetailMetaTime>
          </DetailMetaItem>
          {incident.closedAt ? (
            <DetailMetaItem>
              Closed
              <DetailMetaTime date={incident.closedAt}>
                {formatDistanceToNow(incident.closedAt, { addSuffix: true })}
              </DetailMetaTime>
            </DetailMetaItem>
          ) : (
            <DetailMetaItem>
              {endedAt ? "Lasted" : "Ongoing for"}
              <Text tone="foreground" font="mono">
                {formatDistanceStrict(
                  incident.startedAt,
                  endedAt ?? new Date(),
                )}
              </Text>
            </DetailMetaItem>
          )}
        </DetailMeta>
      </DetailHeader>
      <DetailContent>
        <DetailMain>
          {/* Resolved incidents lead with the postmortem; open ones with the
              timeline. A canceled one is a false alarm: no postmortem. */}
          {resolved ? postmortem : timeline}
          {resolved ? timeline : null}
          {resolved || incident.status === "canceled" ? null : postmortem}
        </DetailMain>
        <DetailAside>
          <DetailSection id="properties">
            <DetailSectionTitle>Properties</DetailSectionTitle>
            <IncidentProperties
              incident={incident}
              lastUpdateAt={events?.[0]?.createdAt}
              onStatusChanged={onStatusChanged}
            />
          </DetailSection>
          <DetailSection id="communication">
            <DetailSectionTitle>Communication</DetailSectionTitle>
            <IncidentCommunication incident={incident} />
          </DetailSection>
        </DetailAside>
      </DetailContent>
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
    </SectionGroup>
  );
}
