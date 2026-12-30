import type { RouterOutputs } from "@openstatus/api";
import { Clock, FileText } from "@openstatus/icons";

import type {
  CommandMenuGroup,
  CommandMenuItem,
  CommandPage,
} from "@/components/command-menu/types";
import { NAV } from "@/config/nav";

import { addStatusReportUpdateItem, statusReportItem } from "./static";

export const INCIDENT_ANCHORS = [
  { id: "activity", label: "Activity", icon: Clock },
  { id: "postmortem", label: "Postmortem", icon: FileText },
];

type Incident = RouterOutputs["incident"]["list"][number];
type StatusReport = RouterOutputs["statusReport"]["list"][number];

export function incidentScopeGroups({
  page,
  incidents,
  statusReports,
}: {
  page: Extract<CommandPage, { type: "incident" }>;
  incidents: Incident[] | undefined;
  statusReports: StatusReport[] | undefined;
}): CommandMenuGroup[] {
  const incident = incidents?.find((i) => i.id === page.id);
  // The incident list embeds the report without its page; the route needs it.
  const report = statusReports?.find(
    (r) => r.id === incident?.statusReport?.id,
  );
  // A canceled incident is a false alarm: the page renders no postmortem.
  const anchors = INCIDENT_ANCHORS.filter(
    (a) => a.id !== "postmortem" || incident?.status !== "canceled",
  );

  const reportItems: CommandMenuItem[] = report
    ? [
        ...(report.status !== "resolved"
          ? [addStatusReportUpdateItem(report)]
          : []),
        statusReportItem(report),
      ]
    : [];

  return [
    {
      heading: page.title,
      key: "incident",
      items: [
        {
          value: "Open incident",
          label: "Open incident",
          icon: NAV.incidents.icon,
          action: { type: "navigate", href: `/incidents/${page.id}` },
        },
        ...anchors.map((anchor) => ({
          value: anchor.label,
          label: anchor.label,
          icon: anchor.icon,
          action: {
            type: "navigate" as const,
            href: `/incidents/${page.id}#${anchor.id}`,
          },
        })),
      ],
    },
    { heading: "Status report", key: "report", items: reportItems },
  ];
}
