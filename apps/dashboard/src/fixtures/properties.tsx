"use client";

import { Add, Linked, Report as ReportIcon, Unlinked } from "@openstatus/icons";
import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useState } from "react";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import { UserAvatar } from "@/components/common/user-avatar";
import {
  ComponentList,
  ComponentListItem,
  ComponentListName,
} from "@/components/content/detail/component-list";
import {
  PropertiesInline,
  PropertiesPanel,
  PropertyItem,
  type PropertyOption,
  PropertySection,
} from "@/components/content/detail/properties";
import {
  PropertyActions,
  PropertyButton,
  PropertyDateTimePicker,
  PropertyError,
  PropertyInput,
  PropertyList,
  PropertyMenuNote,
  PropertyPlaceholder,
  PropertyText,
} from "@/components/content/detail/property-list";
import { AppPanelProvider } from "@/components/content/layout/app-panel";
import { useHydrated } from "@/hooks/use-hydrated";

const SEVERITY = {
  sev1: { label: "SEV-1", variant: "destructive" },
  sev2: { label: "SEV-2", variant: "warning" },
  sev3: { label: "SEV-3", variant: "info" },
} as const;

const STATUS = {
  triage: { label: "Triage", variant: "default" },
  investigating: { label: "Investigating", variant: "destructive" },
  monitoring: { label: "Monitoring", variant: "warning" },
  resolved: { label: "Resolved", variant: "success" },
  canceled: { label: "Canceled", variant: "default" },
} as const;

const NONE = "none";
const MEMBERS = [
  "Thibault Le Ouay Ducasse",
  "Maximilian Kaske",
  // the worst case: one long word with no break opportunity
  "averyveryverylongemailaddresswithoutanybreak@openstatus.example",
];

const LONG_TITLE =
  "Elevated error rates on the public API in eu-west after a configuration push to the edge proxies, with retries piling up on the checkout path and webhook deliveries delayed for every workspace in the region";

const MONITORS = Array.from({ length: 30 }, (_, i) => `monitor-${i + 1}`);

const EVENT_TYPES = [
  "incident.created",
  "incident.updated",
  "status_report.created",
  "status_report.updated",
  "maintenance.created",
  "monitor.updated",
];

function severityOption(option: PropertyOption) {
  const key = option.value as keyof typeof SEVERITY;
  return (
    <>
      <StatusDot variant={SEVERITY[key].variant} shape="square" />
      {option.label}
    </>
  );
}

function statusOption(option: PropertyOption) {
  const key = option.value as keyof typeof STATUS;
  return (
    <>
      <StatusDot variant={STATUS[key].variant} />
      {option.label}
    </>
  );
}

function commanderOption(option: PropertyOption) {
  if (option.value === NONE) return <Text tone="muted">No commander</Text>;
  return (
    <>
      <UserAvatar name={option.label} />
      <Text truncate>{option.label}</Text>
    </>
  );
}

/** Everything stateful lives here, above both renders. */
function useFixtureState() {
  const [severity, setSeverity] = useState<string>("sev2");
  const [status, setStatus] = useState<keyof typeof STATUS>("investigating");
  const [commander, setCommander] = useState<string>(MEMBERS[0]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [schedule, setSchedule] = useState({
    from: new Date("2026-12-03T10:00:00Z"),
    to: new Date("2026-12-03T12:00:00Z"),
  });
  const [draft, setDraft] = useState<{ from: Date; to: Date } | null>(null);
  const [variables, setVariables] = useState<Record<string, string>>({
    region: "eu-west",
    runbook_owner: "",
  });
  return {
    severity,
    setSeverity,
    status,
    setStatus,
    commander,
    setCommander,
    confirmCancel,
    setConfirmCancel,
    schedule,
    setSchedule,
    draft,
    setDraft,
    variables,
    setVariables,
  };
}

type FixtureState = ReturnType<typeof useFixtureState>;

function Schedule({ state }: { state: FixtureState }) {
  const hydrated = useHydrated();
  const from = state.draft?.from ?? state.schedule.from;
  const to = state.draft?.to ?? state.schedule.to;
  const dirty = state.draft !== null;
  const invalid = to <= from;
  const picker = (which: "from" | "to") =>
    hydrated ? (
      <PropertyDateTimePicker
        aria-label={which === "from" ? "From" : "To"}
        value={which === "from" ? from : to}
        onChange={(date) =>
          state.setDraft(
            which === "from" ? { from: date, to } : { from, to: date },
          )
        }
      />
    ) : (
      <PropertyPlaceholder />
    );
  return (
    <>
      <PropertyItem label="From" inline="hide" editor={picker("from")}>
        Dec 3, 10:00
      </PropertyItem>
      <PropertyItem
        label="To"
        inline="hide"
        editor={
          <>
            {picker("to")}
            {dirty ? (
              <PropertyActions>
                <PropertyButton
                  disabled={invalid}
                  onClick={() => {
                    state.setSchedule({ from, to });
                    state.setDraft(null);
                  }}
                >
                  Save
                </PropertyButton>
                <PropertyButton
                  variant="ghost"
                  onClick={() => state.setDraft(null)}
                >
                  Reset
                </PropertyButton>
                {invalid ? (
                  <PropertyError>End must be after start</PropertyError>
                ) : null}
              </PropertyActions>
            ) : null}
          </>
        }
      >
        Dec 3, 12:00
      </PropertyItem>
    </>
  );
}

function Definitions({
  state,
  closed = false,
  loading = false,
}: {
  state: FixtureState;
  closed?: boolean;
  loading?: boolean;
}) {
  const transitions: (keyof typeof STATUS)[] =
    state.status === "resolved" || state.status === "canceled"
      ? []
      : ["monitoring", "resolved", "canceled"];
  return (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Severity"
          disabled={closed}
          options={Object.entries(SEVERITY).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
          value={state.severity}
          onValueChange={state.setSeverity}
          renderOption={severityOption}
        />
        <PropertyItem
          label="Status"
          disabled={closed || transitions.length === 0}
          options={[
            { value: state.status, label: STATUS[state.status].label },
            ...transitions
              .filter((s) => s !== state.status)
              .map((s) => ({ value: s, label: STATUS[s].label })),
            { value: "triage", label: "Triage", disabled: true },
          ]}
          value={state.status}
          onValueChange={(value) => {
            // canceling closes the incident for good: confirm first
            if (value === "canceled") state.setConfirmCancel(true);
            else state.setStatus(value as keyof typeof STATUS);
          }}
          renderOption={statusOption}
        />
        <PropertyItem
          label="Commander"
          disabled={closed}
          options={[
            { value: NONE, label: "No commander" },
            ...MEMBERS.map((name) => ({ value: name, label: name })),
            // a seat the plan does not include
            { value: "Guest", label: "Guest", locked: true },
          ]}
          value={state.commander}
          onValueChange={state.setCommander}
          renderOption={commanderOption}
        />
        <PropertyItem label="Started">
          <HoverCardTimestamp
            date={new Date("2026-12-03T09:41:00Z")}
            side="left"
          >
            <Text>Dec 03, 2026 09:41</Text>
          </HoverCardTimestamp>
        </PropertyItem>
        <PropertyItem label="Duration" tabular>
          2h 14m
        </PropertyItem>
        <PropertyItem label="Acked in" inline="hide" tabular>
          {null}
        </PropertyItem>
        <PropertyItem label="Declared by" inline="hide">
          {MEMBERS[2]}
        </PropertyItem>
        <PropertyItem
          label="Window"
          panel={false}
          editor={<Schedule state={state} />}
        >
          Dec 3, 10:00 → 12:00
        </PropertyItem>
        <Schedule state={state} />
        <PropertyItem label="Subscribers" pending={loading}>
          1,204
        </PropertyItem>
      </PropertySection>
      <PropertySection label="Communication">
        <PropertyItem
          label="Status report"
          disabled={closed}
          icon={<StatusDot variant="warning" />}
          menu={
            <>
              <DropdownMenuItem>
                <Add />
                Post public update
              </DropdownMenuItem>
              <DropdownMenuItem>
                <ReportIcon />
                Open report
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <Unlinked />
                Unlink
              </DropdownMenuItem>
            </>
          }
        >
          {LONG_TITLE}
        </PropertyItem>
        <PropertyItem
          label="Postmortem"
          muted
          disabled={closed}
          menu={
            <>
              <PropertyMenuNote>
                Nothing here is public. Customers only see what you publish on
                your status page.
              </PropertyMenuNote>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <Linked />
                Link existing
              </DropdownMenuItem>
            </>
          }
        >
          Not published
        </PropertyItem>
        <PropertyItem
          label="Status page"
          href="https://status.openstatus.dev"
          external
        >
          openstatus status
        </PropertyItem>
        <PropertyItem label="Incident" href="/incidents/1" inline="hide">
          INC-1042
        </PropertyItem>
        <PropertyItem label="Slack" muted inline="hide">
          No channel
        </PropertyItem>
      </PropertySection>
      <PropertySection
        label="Affected components"
        count={0}
        summary="None"
        muted
        note="Subscribers won't see which part of the service is down."
      >
        <PropertyList>
          <PropertyItem label="Components" muted>
            No components
          </PropertyItem>
        </PropertyList>
      </PropertySection>
      <PropertySection
        label="Monitors"
        count={MONITORS.length}
        summary={String(MONITORS.length)}
      >
        <ComponentList>
          {MONITORS.map((name) => (
            <ComponentListItem key={name}>
              <StatusDot variant="warning" />
              <ComponentListName>{name}</ComponentListName>
            </ComponentListItem>
          ))}
        </ComponentList>
      </PropertySection>
      <PropertySection label="Variables">
        {Object.entries(state.variables).map(([name, value]) => (
          <PropertyItem
            key={name}
            label={name}
            mono
            muted={!value}
            editor={
              <PropertyInput
                aria-label={name}
                placeholder="Not set"
                value={value}
                onChange={(e) =>
                  state.setVariables({
                    ...state.variables,
                    [name]: e.target.value,
                  })
                }
              />
            }
          >
            {value || "Not set"}
          </PropertyItem>
        ))}
      </PropertySection>
      <PropertySection
        label="Listening for"
        summary={`${EVENT_TYPES.length} events`}
        inline="hide"
      >
        <PropertyList>
          {EVENT_TYPES.map((type) => (
            <PropertyItem key={type} label="Event">
              {type}
            </PropertyItem>
          ))}
          {/* a value the row clips: hovering shows it in full */}
          <PropertyItem label="Event">
            <PropertyText>
              status_report_update.component_impact_changed
            </PropertyText>
          </PropertyItem>
        </PropertyList>
      </PropertySection>
    </>
  );
}

function Case({
  title,
  closed,
  loading,
}: {
  title: string;
  closed?: boolean;
  loading?: boolean;
}) {
  const state = useFixtureState();
  const defs = <Definitions state={state} closed={closed} loading={loading} />;
  return (
    <Stack gap="4">
      <Text size="sm" weight="medium">
        {title}
      </Text>
      <PropertiesInline>{defs}</PropertiesInline>
      <Grid cols={{ base: "1", md: "2", xl: "3" }} gap="4">
        <GridItem>
          <PropertiesPanel>{defs}</PropertiesPanel>
        </GridItem>
      </Grid>
      {/* rendered once, outside both renders */}
      <AlertDialog
        open={state.confirmCancel}
        onOpenChange={state.setConfirmCancel}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this incident?</AlertDialogTitle>
            <AlertDialogDescription>
              Canceling closes the incident for good.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep open</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                state.setStatus("canceled");
                state.setConfirmCancel(false);
              }}
            >
              Cancel incident
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Stack>
  );
}

export function PropertiesFixture() {
  return (
    // the kit page has no shell; the line needs the panel's context
    <AppPanelProvider>
      <Stack gap="8">
        <Case title="Open" />
        <Case title="Closed, loading" closed loading />
      </Stack>
    </AppPanelProvider>
  );
}
