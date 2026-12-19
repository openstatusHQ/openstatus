"use client";

import type { RouterOutputs } from "@openstatus/api";
import { deserialize } from "@openstatus/assertions";
import { monitorPeriodicity } from "@openstatus/db/src/schema/constants";
import { Logs } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { heartbeatExpectation } from "@openstatus/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import { MonitorTypeLabel } from "@/components/common/monitor/type-label";
import { StatusDot } from "@/components/common/status/dot";
import { TagList } from "@/components/common/tag/tag";
import {
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyCopy } from "@/components/content/detail/property-list";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SidebarPanelFooterButton } from "@/components/content/nav/sidebar-panel";
import { useMaintenanceTick } from "@/components/maintenances/use-maintenance-status";
import { assertionCondition, assertionLabel } from "@/data/assertions";
import {
  getHeartbeatHealth,
  heartbeatHealthConfig,
} from "@/data/heartbeat.client";
import { getMonitorHealth, monitorHealthConfig } from "@/data/monitors.client";
import { config as notifierConfig } from "@/data/notifications.client";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  formatMonitorVisibility,
  useMonitorVisibility,
} from "@/hooks/use-monitor-visibility";
import { useNow } from "@/hooks/use-now";
import {
  formatClockOrDay,
  formatDurationShort,
  formatMilliseconds,
} from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

const PERIODICITY = monitorPeriodicity.filter((p) => p !== "other");
const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

type Monitor = NonNullable<RouterOutputs["monitor"]["get"]>;

// own component: the clock re-renders this row, not the sidebar
function HeartbeatStatus({ monitor }: { monitor: Monitor }) {
  const trpc = useTRPC();
  const { data: heartbeat } = useQuery(
    trpc.monitor.heartbeat.queryOptions({ id: monitor.id }),
  );
  const now = useNow(10_000);
  // the server has no clock to share: "late" only shows once hydrated
  const hydrated = useHydrated();
  if (!heartbeat) return <PropertyItem label="Status" />;
  const health = getHeartbeatHealth(
    monitor,
    heartbeat,
    hydrated ? now : new Date(0),
  );
  const { label, status } = heartbeatHealthConfig[health];
  return (
    <PropertyItem label="Status" icon={<StatusDot variant={status} />}>
      {label}
    </PropertyItem>
  );
}

export function Sidebar() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  // The settings tab edits the same fields in forms that keep their own
  // copy: read-only there, or a later Submit would undo a change made here.
  const readOnly = usePathname().endsWith("/edit");
  const trpc = useTRPC();
  const { data: monitor } = useQuery(
    trpc.monitor.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const visibility = useMonitorVisibility(Number.parseInt(id));
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const queryClient = useQueryClient();
  // one setting per call; the service leaves the rest of the monitor alone
  const update = useMutation(
    trpc.monitor.updateConfig.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() }),
      onError: (error) => {
        toast.error(errorMessage(error, "Failed to save"));
      },
    }),
  );

  const until = monitor?.maintenance?.until;
  useMaintenanceTick(until ? [{ from: until, to: until }] : []);

  if (!monitor) return null;

  const assertions = monitor.assertions ? deserialize(monitor.assertions) : [];
  const isHeartbeat = monitor.jobType === "heartbeat";
  // the lists' wording, and a paused monitor reads as inactive here too
  const health = monitorHealthConfig[getMonitorHealth(monitor)];
  const inMaintenance = getMonitorHealth(monitor) === "maintenance";

  const regions = [
    ...monitor.regions.toSorted((a, b) => a.localeCompare(b)),
    ...(monitor.privateLocations ?? [])
      .map((location) => location.name)
      .toSorted((a, b) => a.localeCompare(b)),
  ];

  return (
    <AppPanel
      view="monitor"
      kind="reference"
      title="Monitor"
      footer={
        <SidebarPanelFooterButton
          onClick={() => router.push(`/monitors/${id}/logs`)}
        >
          <Logs />
          <Text>View all logs</Text>
        </SidebarPanelFooterButton>
      }
    >
      <PropertiesPanel>
        <PropertySection label="Overview">
          {inMaintenance && monitor.maintenance ? (
            <PropertyItem label="Status" icon={<StatusDot variant="info" />}>
              {`Maintenance until ${formatClockOrDay(monitor.maintenance.until)}`}
            </PropertyItem>
          ) : isHeartbeat ? (
            <HeartbeatStatus monitor={monitor} />
          ) : (
            <PropertyItem
              label="Status"
              icon={<StatusDot variant={health.variant} />}
            >
              {health.label}
            </PropertyItem>
          )}
          <PropertyItem label="Type">
            <MonitorTypeLabel jobType={monitor.jobType} />
          </PropertyItem>
          <PropertyItem label={isHeartbeat ? "Schedule" : "Endpoint"}>
            <PropertyCopy>
              {isHeartbeat
                ? heartbeatExpectation(monitor)
                : monitor.url.replace(/^https?:\/\//, "")}
            </PropertyCopy>
          </PropertyItem>
          {isHeartbeat ? null : (
            <PropertyItem label="Regions">
              <PropertyCopy>
                {regions.length > 6
                  ? `${regions.length} regions`
                  : regions.join(", ")}
              </PropertyCopy>
            </PropertyItem>
          )}
          <PropertyItem label="Tags">
            {monitor.tags.length > 0 ? <TagList tags={monitor.tags} /> : null}
          </PropertyItem>
        </PropertySection>
        <PropertySection label="Configuration">
          <PropertyItem
            label="Checks"
            disabled={readOnly}
            saving={update.isPending}
            options={[
              { value: "true", label: "Running" },
              { value: "false", label: "Paused" },
            ]}
            value={String(monitor.active)}
            onValueChange={(value) =>
              update.mutate({ id: monitor.id, active: value === "true" })
            }
          />
          {isHeartbeat ? null : (
            <>
              <PropertyItem
                label="Periodicity"
                disabled={readOnly}
                saving={update.isPending}
                // the plan decides how often: what it leaves out is locked.
                // The stored value stays pickable; nothing is until the
                // workspace has loaded.
                options={PERIODICITY.map((periodicity) => ({
                  value: periodicity,
                  label: periodicity,
                  disabled: !workspace,
                  locked:
                    !!workspace &&
                    periodicity !== monitor.periodicity &&
                    !workspace.limits.periodicity.includes(periodicity),
                }))}
                value={monitor.periodicity}
                onValueChange={(value) =>
                  update.mutate({
                    id: monitor.id,
                    periodicity: value as (typeof PERIODICITY)[number],
                  })
                }
              />
              <PropertyItem label="Timeout">
                <PropertyCopy>
                  {/* durations read "45s" everywhere; keep sub-second precision */}
                  {monitor.timeout % 1000 === 0
                    ? formatDurationShort(monitor.timeout)
                    : formatMilliseconds(monitor.timeout)}
                </PropertyCopy>
              </PropertyItem>
              <PropertyItem
                label="Redirects"
                disabled={readOnly}
                saving={update.isPending}
                options={YES_NO}
                value={String(monitor.followRedirects)}
                onValueChange={(value) =>
                  update.mutate({
                    id: monitor.id,
                    followRedirects: value === "true",
                  })
                }
              />
            </>
          )}
          <PropertyItem label="Visibility">
            <PropertyCopy>{formatMonitorVisibility(visibility)}</PropertyCopy>
          </PropertyItem>
        </PropertySection>
        {monitor.notifications.length > 0 ? (
          <PropertySection
            label="Notifications"
            count={monitor.notifications.length}
          >
            {/* `notification.data` holds the notifier's secrets (webhook URLs,
                API keys): never render it here. */}
            {monitor.notifications.map((notification) => (
              // TODO: add the ?id= to the href and open the sheet
              <PropertyItem
                key={notification.id}
                label={notifierConfig[notification.provider].label}
                href="/notifications"
              >
                {notification.name}
              </PropertyItem>
            ))}
          </PropertySection>
        ) : (
          <PropertySection label="Notifications">
            <PropertyItem label="Notifiers" muted>
              No notifiers
            </PropertyItem>
          </PropertySection>
        )}
        {assertions.length > 0 ? (
          <PropertySection label="Assertions" count={assertions.length}>
            {assertions.map((assertion, index) => (
              <PropertyItem
                key={index}
                label={assertionLabel(assertion.schema)}
              >
                <PropertyCopy>
                  {assertionCondition(assertion.schema)}
                </PropertyCopy>
              </PropertyItem>
            ))}
          </PropertySection>
        ) : (
          <PropertySection label="Assertions">
            <PropertyItem label="Assertions" muted>
              No assertions
            </PropertyItem>
          </PropertySection>
        )}
      </PropertiesPanel>
    </AppPanel>
  );
}
