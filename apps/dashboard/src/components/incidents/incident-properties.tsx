"use client";

import type { RouterOutputs } from "@openstatus/api";
import {
  type IncidentStatus,
  incidentAwaitsAcknowledgement,
  incidentSeverity,
} from "@openstatus/db/src/schema/incidents/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { personName } from "@openstatus/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  format,
  formatDistanceStrict,
  formatDistanceToNowStrict,
} from "date-fns";
import { useState } from "react";
import { toast } from "sonner";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/status-dot";
import { UserAvatar } from "@/components/common/user-avatar";
import {
  Property,
  PropertyLabel,
  PropertyList,
  PropertySelectItem,
  PropertySelectTrigger,
  PropertyValue,
} from "@/components/content/detail/property-list";
import {
  incidentEndedAt,
  incidentResponseTimes,
  severityConfig,
  statusConfig,
} from "@/data/managed-incidents.client";
import { formatDurationShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

import { ConfirmCloseDialog } from "./confirm-close-dialog";
import { useInvalidateIncident } from "./use-invalidate-incident";

type Incident = NonNullable<RouterOutputs["incident"]["get"]>;

const NONE = "none";

export function IncidentProperties({
  incident,
  lastUpdateAt,
  onStatusChanged,
}: {
  incident: Incident;
  lastUpdateAt?: Date;
  onStatusChanged: (status: IncidentStatus, note: string) => void;
}) {
  const trpc = useTRPC();
  const { data: members } = useQuery(trpc.member.list.queryOptions());
  const [confirmCancel, setConfirmCancel] = useState(false);
  const closed = incident.closedAt !== null;

  const invalidate = useInvalidateIncident(incident.id);
  const onError = (error: { message: string }) => {
    toast.error(errorMessage(error, "Failed to save"));
  };
  const update = useMutation(
    trpc.incident.update.mutationOptions({
      onSuccess: invalidate,
      onError,
    }),
  );
  const setStatus = useMutation(
    trpc.incident.setStatus.mutationOptions({
      onSuccess: async (row) => {
        await invalidate();
        setConfirmCancel(false);
        if (row) onStatusChanged(row.status, "");
      },
      onError,
    }),
  );

  const severity = severityConfig[incident.severity];
  const status = statusConfig[incident.status];
  const commander = personName(incident.commander);
  const endedAt = incidentEndedAt(incident);
  const responseTimes = incidentResponseTimes(incident);
  const acknowledgedBy = personName(incident.acknowledgedByUser);

  return (
    <PropertyList>
      <ConfirmCloseDialog
        kind="cancel"
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        pending={setStatus.isPending}
        onConfirm={() =>
          setStatus.mutate({ id: incident.id, status: "canceled" })
        }
      />
      <Property>
        <PropertyLabel>Severity</PropertyLabel>
        <PropertyValue>
          {closed ? (
            <>
              <StatusDot variant={severity.variant} shape="square" />
              {severity.label}
            </>
          ) : (
            <Select
              value={incident.severity}
              onValueChange={(value) => {
                const next = incidentSeverity.find((s) => s === value);
                if (next) update.mutate({ id: incident.id, severity: next });
              }}
            >
              <PropertySelectTrigger aria-label="Severity">
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                {incidentSeverity.map((s) => (
                  <PropertySelectItem key={s} value={s}>
                    <StatusDot
                      variant={severityConfig[s].variant}
                      shape="square"
                    />
                    {severityConfig[s].label}
                  </PropertySelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </PropertyValue>
      </Property>
      <Property>
        <PropertyLabel>Status</PropertyLabel>
        <PropertyValue>
          {incident.allowedTransitions.length === 0 ? (
            <>
              <StatusDot variant={status.variant} />
              {status.label}
              {closed && incident.status !== "canceled" ? " · closed" : null}
            </>
          ) : (
            <Select
              value={incident.status}
              onValueChange={(value) => {
                const next = incident.allowedTransitions.find(
                  (s) => s === value,
                );
                if (!next) return;
                // Canceling closes the incident for good; ask first.
                if (next === "canceled") setConfirmCancel(true);
                else setStatus.mutate({ id: incident.id, status: next });
              }}
            >
              <PropertySelectTrigger aria-label="Status">
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                {[incident.status, ...incident.allowedTransitions].map((s) => (
                  <PropertySelectItem key={s} value={s}>
                    <StatusDot variant={statusConfig[s].variant} />
                    {statusConfig[s].label}
                  </PropertySelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </PropertyValue>
      </Property>
      <Property>
        <PropertyLabel>Commander</PropertyLabel>
        <PropertyValue>
          {closed ? (
            commander ? (
              <>
                <UserAvatar
                  name={commander}
                  src={incident.commander?.photoUrl}
                />
                <Text truncate>{commander}</Text>
              </>
            ) : (
              <Text tone="muted">No commander</Text>
            )
          ) : (
            <Select
              value={incident.commanderId ? String(incident.commanderId) : NONE}
              onValueChange={(value) =>
                update.mutate({
                  id: incident.id,
                  commanderId: value === NONE ? null : Number(value),
                })
              }
            >
              <PropertySelectTrigger aria-label="Commander">
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                <PropertySelectItem value={NONE}>
                  <Text tone="muted">No commander</Text>
                </PropertySelectItem>
                {(members ?? []).map((member) => {
                  const name =
                    personName(member.user) ?? `User ${member.user.id}`;
                  return (
                    <PropertySelectItem
                      key={member.user.id}
                      value={String(member.user.id)}
                    >
                      <UserAvatar name={name} src={member.user.photoUrl} />
                      <Text truncate>{name}</Text>
                    </PropertySelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}
        </PropertyValue>
      </Property>
      <Property>
        <PropertyLabel>Started at</PropertyLabel>
        <PropertyValue>
          <HoverCardTimestamp date={incident.startedAt} side="left">
            <Text>{format(incident.startedAt, "LLL dd, y HH:mm")}</Text>
          </HoverCardTimestamp>
        </PropertyValue>
      </Property>
      <Property>
        <PropertyLabel>Duration</PropertyLabel>
        <PropertyValue>
          {formatDistanceStrict(incident.startedAt, endedAt ?? new Date())}
          {endedAt ? null : (
            <>
              <StatusDot variant="destructive" size="sm" />
              <Text srOnly>ongoing</Text>
            </>
          )}
        </PropertyValue>
      </Property>
      {(
        [
          ["Acked in", responseTimes.acknowledge],
          ["Mitigated in", responseTimes.mitigate],
          ["Resolved in", responseTimes.resolve],
        ] as const
      ).map(([label, ms]) => (
        <Property key={label}>
          <PropertyLabel>{label}</PropertyLabel>
          <PropertyValue tabular>
            {ms === null ? (
              <Text tone="muted">—</Text>
            ) : (
              formatDurationShort(ms)
            )}
          </PropertyValue>
        </Property>
      ))}
      {lastUpdateAt ? (
        <Property>
          <PropertyLabel>Last update</PropertyLabel>
          <PropertyValue>
            <HoverCardTimestamp date={lastUpdateAt} side="left">
              <Text>
                {formatDistanceToNowStrict(lastUpdateAt, { addSuffix: true })}
              </Text>
            </HoverCardTimestamp>
          </PropertyValue>
        </Property>
      ) : null}
      <Property>
        <PropertyLabel>Declared by</PropertyLabel>
        <PropertyValue>
          <Text truncate>
            {personName(incident.declaredByUser) ?? "System"}
          </Text>
        </PropertyValue>
      </Property>
      <Property>
        <PropertyLabel>Acknowledged</PropertyLabel>
        <PropertyValue>
          {incident.acknowledgedAt ? (
            <>
              {acknowledgedBy ? (
                <>
                  <UserAvatar
                    name={acknowledgedBy}
                    src={incident.acknowledgedByUser?.photoUrl}
                  />
                  <Text truncate>{acknowledgedBy}</Text>
                </>
              ) : null}
              <HoverCardTimestamp date={incident.acknowledgedAt} side="left">
                <Text tone={acknowledgedBy ? "muted" : undefined}>
                  {format(incident.acknowledgedAt, "LLL dd, HH:mm")}
                </Text>
              </HoverCardTimestamp>
            </>
          ) : (
            <Text tone="muted">
              {incidentAwaitsAcknowledgement(incident) ? "Not yet" : "—"}
            </Text>
          )}
        </PropertyValue>
      </Property>
    </PropertyList>
  );
}
