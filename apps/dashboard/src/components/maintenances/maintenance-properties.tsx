"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import { useState } from "react";
import { toast } from "sonner";

import { StatusDot } from "@/components/common/status/dot";
import { UserAvatar } from "@/components/common/user-avatar";
import { DetailMetaTime } from "@/components/content/detail/detail";
import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import {
  PropertyActions,
  PropertyButton,
  PropertyDateTimePicker,
  PropertyError,
  PropertyList,
  PropertyPlaceholder,
  PropertySkeleton,
} from "@/components/content/detail/property-list";
import { Notifications } from "@/components/status-pages/notifications";
import { affectedSummary } from "@/components/status-reports/status-report-properties";
import { distinctEditor } from "@/data/attribution.client";
import {
  type MaintenanceStatus,
  maintenanceStatusConfig,
} from "@/data/overview-events.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatDateTimeRange, formatDurationShort } from "@/lib/formatter";

import { MaintenanceComponents } from "./maintenance-components";
import { useUpdateMaintenance } from "./use-update-maintenance";

type Maintenance = NonNullable<RouterOutputs["maintenance"]["get"]>;

/** The definitions mount twice: the draft and mutations live here, once. */
export function useMaintenanceProperties(maintenance: Maintenance) {
  // null = pristine: the pickers follow the server copy until edited.
  const [draft, setDraft] = useState<{ from: Date; to: Date } | null>(null);
  const from = draft?.from ?? maintenance.from;
  const to = draft?.to ?? maintenance.to;
  const schedule = useUpdateMaintenance(maintenance.id, {
    onSuccess: () => {
      toast.success("Schedule saved");
      setDraft(null);
    },
  });
  const components = useUpdateMaintenance(maintenance.id);

  return {
    from,
    to,
    dirty:
      draft !== null &&
      (from.getTime() !== maintenance.from.getTime() ||
        to.getTime() !== maintenance.to.getTime()),
    invalid: to <= from,
    setFrom: (date: Date) => setDraft({ from: date, to }),
    setTo: (date: Date) => setDraft({ from, to: date }),
    save: () => schedule.update({ startDate: from, endDate: to }),
    reset: () => setDraft(null),
    isSaving: schedule.isPending,
    components,
  };
}

export type MaintenancePropertiesState = ReturnType<
  typeof useMaintenanceProperties
>;

export function MaintenanceProperties({
  maintenance,
  page,
  status,
  publicUrl,
  state,
}: {
  maintenance: Maintenance;
  page: {
    id: number;
    title: string;
    pageComponents: { id: number; name: string; groupId?: number | null }[];
    pageComponentGroups: { id: number; name: string }[];
  };
  status: MaintenanceStatus;
  publicUrl: string;
  state: MaintenancePropertiesState;
}) {
  // the formatted dates and the timezone are browser-local
  const hydrated = useHydrated();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const author = maintenance.createdByUser;
  const editor = distinctEditor(maintenance);
  // service returns updates newest first
  const latest = maintenance.updates[0];
  const selected = maintenance.pageComponents;

  const picker = (which: "from" | "to") =>
    hydrated ? (
      <PropertyDateTimePicker
        aria-label={which === "from" ? "From" : "To"}
        value={which === "from" ? state.from : state.to}
        onChange={which === "from" ? state.setFrom : state.setTo}
      />
    ) : (
      <PropertyPlaceholder />
    );

  return (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          icon={<StatusDot variant={maintenanceStatusConfig[status].variant} />}
        >
          {maintenanceStatusConfig[status].label}
        </PropertyItem>
        {latest ? (
          <PropertyItem label="Last update" inline="hide">
            <DetailMetaTime date={latest.date} />
          </PropertyItem>
        ) : null}
        {/* the Updates heading already counts them */}
        <PropertyItem label="Updates" inline="hide" tabular>
          {String(maintenance.updates.length)}
        </PropertyItem>
        <PropertyItem
          label="Status page"
          inline="hide"
          href={publicUrl}
          external
        >
          {page.title}
        </PropertyItem>
        {author ? (
          <PropertyItem
            label="Created by"
            inline="hide"
            icon={<UserAvatar name={author.name} src={author.photoUrl} />}
          >
            {author.name}
          </PropertyItem>
        ) : null}
        {editor ? (
          <PropertyItem
            label="Edited by"
            inline="hide"
            icon={<UserAvatar name={editor.name} src={editor.photoUrl} />}
          >
            {editor.name}
          </PropertyItem>
        ) : null}
        <PropertyItem label="Timezone" inline="hide" pending={!hydrated}>
          {timezone}
        </PropertyItem>
      </PropertySection>
      {/* one Window on the line, its popover edits From and To; in the panel
          they are rows, so nothing is counted twice in "+N more" */}
      <PropertySection
        label="Window"
        summary={
          hydrated ? (
            formatDateTimeRange(maintenance.from, maintenance.to)
          ) : (
            <PropertySkeleton />
          )
        }
      >
        <PropertyList>
          <PropertyItem label="From" editor={picker("from")} />
          <PropertyItem
            label="To"
            editor={
              <>
                {picker("to")}
                {state.dirty ? (
                  <PropertyActions>
                    <PropertyButton
                      disabled={state.invalid || state.isSaving}
                      onClick={state.save}
                    >
                      Save
                    </PropertyButton>
                    <PropertyButton
                      variant="ghost"
                      disabled={state.isSaving}
                      onClick={state.reset}
                    >
                      Reset
                    </PropertyButton>
                    {state.invalid ? (
                      <PropertyError>End must be after start</PropertyError>
                    ) : null}
                  </PropertyActions>
                ) : null}
              </>
            }
          />
          <PropertyItem
            label="Duration"
            icon={
              status === "in-progress" ? (
                <>
                  <StatusDot variant="warning" size="sm" />
                  <Text srOnly>in progress</Text>
                </>
              ) : undefined
            }
          >
            {formatDurationShort(
              maintenance.to.getTime() - maintenance.from.getTime(),
            )}
          </PropertyItem>
        </PropertyList>
      </PropertySection>
      <PropertySection
        label="Affected components"
        count={selected.length}
        summary={affectedSummary(selected)}
        muted={selected.length === 0}
      >
        <MaintenanceComponents
          maintenance={maintenance}
          components={page.pageComponents}
          groups={page.pageComponentGroups}
          update={state.components.update}
          isPending={state.components.isPending}
        />
      </PropertySection>
      <Notifications pageId={page.id} />
    </>
  );
}
