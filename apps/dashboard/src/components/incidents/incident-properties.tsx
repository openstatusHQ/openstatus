"use client";

import type { RouterOutputs } from "@openstatus/api";
import {
  type IncidentSeverity,
  type IncidentStatus,
  incidentAwaitsAcknowledgement,
  incidentSeverity,
} from "@openstatus/db/src/schema/incidents/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import { personName } from "@openstatus/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import { UserAvatar } from "@/components/common/user-avatar";
import {
  PropertyItem,
  type PropertyOption,
  PropertySection,
} from "@/components/content/detail/properties";
import {
  incidentEndedAt,
  incidentResponseTimes,
  severityConfig,
  statusConfig,
} from "@/data/managed-incidents.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { useNow } from "@/hooks/use-now";
import {
  formatDateTimeShort,
  formatDistanceToNowShort,
  formatDurationShort,
} from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

import { ConfirmCloseDialog } from "./confirm-close-dialog";
import { useInvalidateIncident } from "./use-invalidate-incident";

type Incident = NonNullable<RouterOutputs["incident"]["get"]>;

const NONE = "none";

function severityOption(option: PropertyOption) {
  const config = severityConfig[option.value as IncidentSeverity];
  return (
    <>
      <StatusDot variant={config.variant} shape="square" />
      {option.label}
    </>
  );
}

function statusOption(option: PropertyOption) {
  return (
    <>
      <StatusDot
        variant={statusConfig[option.value as IncidentStatus].variant}
      />
      {option.label}
    </>
  );
}

/** Mounted twice at once: mutations and dialogs live here; render `dialogs` once. */
export function useIncidentProperties({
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
  // local-time text differs between server and browser
  const hydrated = useHydrated();
  // keeps the duration and "last update" moving on an open incident
  const now = useNow(60_000);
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

  const commander = personName(incident.commander);
  const endedAt = incidentEndedAt(incident);
  const responseTimes = incidentResponseTimes(incident);
  const acknowledgedBy = personName(incident.acknowledgedByUser);
  const declaredBy = personName(incident.declaredByUser) ?? "System";
  const awaitsAcknowledgement = incidentAwaitsAcknowledgement(incident);

  const commanderOptions: PropertyOption[] = [
    { value: NONE, label: "No commander" },
    ...(members ?? []).map((member) => ({
      value: String(member.user.id),
      label: personName(member.user) ?? `User ${member.user.id}`,
    })),
  ];
  const commanderOption = (option: PropertyOption) => {
    if (option.value === NONE) return <Text tone="muted">No commander</Text>;
    const member = members?.find((m) => String(m.user.id) === option.value);
    return (
      <>
        <UserAvatar name={option.label} src={member?.user.photoUrl} />
        <Text truncate>{option.label}</Text>
      </>
    );
  };

  const time = (date: Date) => (
    <HoverCardTimestamp date={date} side="left">
      <Text>{hydrated ? formatDateTimeShort(date) : null}</Text>
    </HoverCardTimestamp>
  );

  const defs = (
    <PropertySection label="Properties">
      <PropertyItem
        label="Severity"
        disabled={closed}
        saving={update.isPending}
        options={incidentSeverity.map((s) => ({
          value: s,
          label: severityConfig[s].label,
        }))}
        value={incident.severity}
        onValueChange={(value) => {
          const next = incidentSeverity.find((s) => s === value);
          if (next) update.mutate({ id: incident.id, severity: next });
        }}
        renderOption={severityOption}
      />
      {incident.allowedTransitions.length === 0 ? (
        <PropertyItem
          label="Status"
          icon={<StatusDot variant={statusConfig[incident.status].variant} />}
        >
          {closed && incident.status !== "canceled"
            ? `${statusConfig[incident.status].label} (closed)`
            : statusConfig[incident.status].label}
        </PropertyItem>
      ) : (
        <PropertyItem
          label="Status"
          saving={setStatus.isPending}
          options={[incident.status, ...incident.allowedTransitions].map(
            (s) => ({
              value: s,
              label: statusConfig[s].label,
            }),
          )}
          value={incident.status}
          onValueChange={(value) => {
            const next = incident.allowedTransitions.find((s) => s === value);
            if (!next) return;
            // Canceling closes the incident for good; ask first.
            if (next === "canceled") setConfirmCancel(true);
            else setStatus.mutate({ id: incident.id, status: next });
          }}
          renderOption={statusOption}
        />
      )}
      {closed ? (
        <PropertyItem
          label="Commander"
          muted={!commander}
          icon={
            commander ? (
              <UserAvatar name={commander} src={incident.commander?.photoUrl} />
            ) : undefined
          }
        >
          {commander ?? "No commander"}
        </PropertyItem>
      ) : (
        <PropertyItem
          label="Commander"
          saving={update.isPending}
          options={commanderOptions}
          value={incident.commanderId ? String(incident.commanderId) : NONE}
          onValueChange={(value) =>
            update.mutate({
              id: incident.id,
              commanderId: value === NONE ? null : Number(value),
            })
          }
          renderOption={commanderOption}
        />
      )}
      <PropertyItem
        label={endedAt ? "Lasted" : "Ongoing for"}
        tabular
        icon={
          endedAt ? undefined : <StatusDot variant="destructive" size="sm" />
        }
      >
        {formatDurationShort(
          (endedAt ?? now).getTime() - incident.startedAt.getTime(),
        )}
        {endedAt ? null : <Text srOnly> ongoing</Text>}
      </PropertyItem>
      <PropertyItem label="Started at" inline="hide">
        {time(incident.startedAt)}
      </PropertyItem>
      <PropertyItem label="Declared at" inline="hide">
        {time(incident.declaredAt)}
      </PropertyItem>
      <PropertyItem label="Declared by" inline="hide">
        {declaredBy}
      </PropertyItem>
      {incident.closedAt ? (
        <PropertyItem label="Closed at" inline="hide">
          {time(incident.closedAt)}
        </PropertyItem>
      ) : null}
      {(
        [
          ["Acked in", responseTimes.acknowledge],
          ["Mitigated in", responseTimes.mitigate],
          ["Resolved in", responseTimes.resolve],
        ] as const
      ).map(([label, ms]) => (
        <PropertyItem key={label} label={label} inline="hide" tabular>
          {ms === null ? null : formatDurationShort(ms)}
        </PropertyItem>
      ))}
      {lastUpdateAt ? (
        <PropertyItem label="Last update" inline="hide">
          <HoverCardTimestamp date={lastUpdateAt} side="left">
            <Text>
              {hydrated ? formatDistanceToNowShort(lastUpdateAt) : null}
            </Text>
          </HoverCardTimestamp>
        </PropertyItem>
      ) : null}
      <PropertyItem
        label="Acked at"
        inline="hide"
        muted={awaitsAcknowledgement}
      >
        {incident.acknowledgedAt
          ? time(incident.acknowledgedAt)
          : awaitsAcknowledgement
            ? "Not yet"
            : null}
      </PropertyItem>
      {incident.acknowledgedAt && acknowledgedBy ? (
        <PropertyItem
          label="Acked by"
          inline="hide"
          icon={
            <UserAvatar
              name={acknowledgedBy}
              src={incident.acknowledgedByUser?.photoUrl}
            />
          }
        >
          {acknowledgedBy}
        </PropertyItem>
      ) : null}
    </PropertySection>
  );

  const dialogs = (
    <ConfirmCloseDialog
      kind="cancel"
      open={confirmCancel}
      onOpenChange={setConfirmCancel}
      pending={setStatus.isPending}
      onConfirm={() =>
        setStatus.mutate({ id: incident.id, status: "canceled" })
      }
    />
  );

  return { defs, dialogs };
}
