"use client";

import type { RouterOutputs } from "@openstatus/api";
import { deserialize } from "@openstatus/assertions";
import { Logs } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { heartbeatExpectation } from "@openstatus/utils";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";

import { MonitorTypeLabel } from "@/components/common/monitor/monitor-type-label";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TagBadge, TagStack } from "@/components/content/form/monitor";
import { useMaintenanceTick } from "@/components/maintenances/use-maintenance-status";
import { SidebarRight } from "@/components/nav/sidebar-right";
import {
  getHeartbeatHealth,
  heartbeatHealthConfig,
} from "@/data/heartbeat.client";
import { getMonitorHealth } from "@/data/monitors.client";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  formatMonitorVisibility,
  useMonitorVisibility,
} from "@/hooks/use-monitor-visibility";
import { useNow } from "@/hooks/use-now";
import { formatClockOrDay, formatMilliseconds } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

type Monitor = NonNullable<RouterOutputs["monitor"]["get"]>;

// own component: the clock re-renders this word, not the sidebar
function HeartbeatStatus({ monitor }: { monitor: Monitor }) {
  const trpc = useTRPC();
  const { data: heartbeat } = useQuery(
    trpc.monitor.heartbeat.queryOptions({ id: monitor.id }),
  );
  const now = useNow(10_000);
  // the server has no clock to share: "late" only shows once hydrated
  const hydrated = useHydrated();
  if (!heartbeat) return "—";
  const health = getHeartbeatHealth(
    monitor,
    heartbeat,
    hydrated ? now : new Date(0),
  );
  const { label, status } = heartbeatHealthConfig[health];
  return <Text tone={status}>{label}</Text>;
}

export function Sidebar() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const { data: monitor } = useQuery(
    trpc.monitor.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const visibility = useMonitorVisibility(Number.parseInt(id));

  const until = monitor?.maintenance?.until;
  useMaintenanceTick(until ? [{ from: until, to: until }] : []);

  if (!monitor) return null;

  const assertions = monitor.assertions ? deserialize(monitor.assertions) : [];
  const isHeartbeat = monitor.jobType === "heartbeat";
  const inMaintenance = getMonitorHealth(monitor) === "maintenance";

  return (
    <SidebarRight
      header="Monitor"
      metadata={[
        {
          label: "Overview",
          items: [
            {
              label: "External Name",
              value: monitor.externalName || monitor.name,
            },
            {
              label: "Status",
              value:
                inMaintenance && monitor.maintenance ? (
                  <Text tone="info">
                    Maintenance until{" "}
                    {formatClockOrDay(monitor.maintenance.until)}
                  </Text>
                ) : isHeartbeat ? (
                  <HeartbeatStatus monitor={monitor} />
                ) : (
                  <Text
                    tone={
                      monitor.status === "error"
                        ? "destructive"
                        : monitor.status === "degraded"
                          ? "warning"
                          : "success"
                    }
                  >
                    {monitor.status.charAt(0).toUpperCase() +
                      monitor.status.slice(1)}
                  </Text>
                ),
            },
            {
              label: "Type",
              value: <MonitorTypeLabel jobType={monitor.jobType} />,
            },
            {
              label: isHeartbeat ? "Schedule" : "Endpoint",
              value: isHeartbeat
                ? heartbeatExpectation(monitor)
                : monitor.url.replace(/^https?:\/\//, ""),
            },
            ...(isHeartbeat
              ? []
              : [
                  {
                    label: "Regions",
                    value: (() => {
                      const allRegions = [
                        ...monitor.regions,
                        ...(monitor.privateLocations?.map((location) =>
                          location.id.toString(),
                        ) ?? []),
                      ];
                      // Sort regions: numeric sort for private location IDs, alphabetic for region codes
                      const sortedRegions = allRegions.sort((a, b) => {
                        const aNum = Number(a);
                        const bNum = Number(b);
                        // If both are numeric, sort numerically
                        if (!isNaN(aNum) && !isNaN(bNum)) {
                          return aNum - bNum;
                        }
                        // Otherwise, sort alphabetically
                        return a.localeCompare(b);
                      });
                      return sortedRegions.length > 6
                        ? `${sortedRegions.length} regions`
                        : sortedRegions.join(", ");
                    })(),
                  },
                ]),
            {
              label: "Tags",
              value: (
                <TagStack>
                  {monitor.tags.map((tag) => (
                    <TagBadge key={tag.id} color={tag.color}>
                      {tag.name}
                    </TagBadge>
                  ))}
                </TagStack>
              ),
            },
          ],
        },
        {
          label: "Configuration",
          items: isHeartbeat
            ? [
                {
                  label: "Visibility",
                  value: formatMonitorVisibility(visibility),
                },
                { label: "Active", value: String(monitor.active) },
              ]
            : [
                { label: "Periodicity", value: monitor.periodicity },
                {
                  label: "Timeout",
                  value: formatMilliseconds(monitor.timeout),
                },
                {
                  label: "Visibility",
                  value: formatMonitorVisibility(visibility),
                },
                { label: "Active", value: String(monitor.active) },
                {
                  label: "Follow redirects",
                  value: String(monitor.followRedirects),
                },
              ],
        },
        {
          label: "Notifications",
          emptyMessage: "No notifications attached",
          items: monitor.notifications.flatMap((notification) => {
            const arr = [];
            arr.push({
              label: "Name",
              value: (
                <TableCellLink
                  // TODO: add the ?id= to the href and open the sheet
                  href={"/notifications"}
                  value={notification.name}
                />
              ),
            });
            arr.push({
              label: "Type",
              value: notification.provider,
              isNested: true,
            });
            arr.push({
              label: "Value",
              value: notification.data, // TODO: improve this based on the provider - we might wanna parse it!
              isNested: true,
            });
            return arr;
          }),
        },
        {
          label: "Assertions",
          emptyMessage: "No assertions configured",
          items: assertions.flatMap((assertion) => {
            const arr = [];

            arr.push({
              label: "Type",
              value: assertion.schema.type,
            });

            arr.push({
              label: "Compare",
              value: assertion.schema.compare,
              isNested: true,
            });

            if (
              (assertion.schema.type === "header" ||
                assertion.schema.type === "dnsRecord") &&
              assertion.schema.key
            ) {
              arr.push({
                label: "Key",
                value: assertion.schema.key,
                isNested: true,
              });
            }

            arr.push({
              label: "Value",
              value: assertion.schema.target,
              isNested: true,
            });

            return arr;
          }),
        },
        // {
        //   label: "Last Logs",
        //   items: [
        //     ...Array.from({ length: 20 }).map((_, index) => {
        //       const date = new Date(new Date().getTime() - index * 500000);
        //       return {
        //         label: [
        //           "Amsterdam",
        //           "Frankfurt",
        //           "New York",
        //           "Singapore",
        //           "Johannesburg",
        //         ][index % 5],
        //         value: (
        //           <div className="flex items-center justify-between gap-2">
        //             <CircleCheck className="h-4 w-4 text-success" />
        //             <TooltipProvider>
        //               <Tooltip>
        //                 <TooltipTrigger>
        //                   <span className="underline decoration-muted-foreground/50 decoration-dashed underline-offset-2">
        //                     {date.toLocaleTimeString("en-US", {
        //                       hour: "2-digit",
        //                       minute: "2-digit",
        //                     })}
        //                   </span>
        //                 </TooltipTrigger>
        //                 <TooltipContent align="center" side="left">
        //                   {date.toLocaleString("en-US")}
        //                 </TooltipContent>
        //               </Tooltip>
        //             </TooltipProvider>
        //           </div>
        //         ),
        //       };
        //     }),
        //   ],
        // },
      ]}
      footerButton={{
        onClick: () => router.push(`/monitors/${id}/logs`),
        children: (
          <>
            <Logs />
            <Text>View all logs</Text>
          </>
        ),
      }}
    />
  );
}
