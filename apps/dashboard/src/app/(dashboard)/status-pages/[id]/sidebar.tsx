"use client";

import { ExternalLink } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import {
  BadgePreview,
  FaviconPreview,
} from "@/components/common/badge/badge-preview";
import { Link } from "@/components/common/link/link";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellLink } from "@/components/common/table-cell/link";
import { SidebarRight } from "@/components/nav/sidebar-right";
import { getPageUrl } from "@/data/status-pages.client";
import { configurationLabels } from "@/data/uptime-calculation.client";
import { useTRPC } from "@/lib/trpc/client";

export function Sidebar() {
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const { data: statusPage } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );

  if (!statusPage) return null;

  const BADGE_URL = `${getPageUrl(statusPage)}/badge/v2`;

  return (
    <SidebarRight
      header="Status Page"
      metadata={[
        {
          label: "Overview",
          items: [
            {
              label: "Slug",
              value: (
                <Link href={getPageUrl(statusPage)} target="_blank">
                  {statusPage.slug}
                </Link>
              ),
            },
            {
              label: "Access Type",
              value: statusPage.accessType,
            },
            {
              label: "Domain",
              value: statusPage.customDomain || (
                <TableCellEmpty>No domain</TableCellEmpty>
              ),
            },
            {
              label: "Favicon",
              value: statusPage.icon ? (
                <FaviconPreview src={statusPage.icon} />
              ) : (
                <TableCellEmpty>No favicon</TableCellEmpty>
              ),
            },
            {
              label: "Badge",
              value: <BadgePreview src={BADGE_URL} />,
            },
          ],
        },
        {
          label: "Configuration",
          items: [
            {
              label: "Theme",
              value: statusPage.configuration?.theme ?? (
                <TableCellEmpty>Default</TableCellEmpty>
              ),
            },
            {
              label: "Status source",
              value: statusPage.configuration?.type ? (
                configurationLabels.type[statusPage.configuration.type]
              ) : (
                <TableCellEmpty>Default</TableCellEmpty>
              ),
            },
            {
              label: "Card shows",
              value: statusPage.configuration?.value ? (
                configurationLabels.value[statusPage.configuration.value]
              ) : (
                <TableCellEmpty>Default</TableCellEmpty>
              ),
            },
            {
              label: "Show uptime percentage",
              value: statusPage.configuration?.uptime ? "Yes" : "No",
            },
          ],
        },
        {
          label: "Monitors",
          emptyMessage: "No monitors attached",
          items: statusPage.pageComponents.flatMap((component) => {
            const arr = [];
            arr.push({
              label: "Name",
              value: (
                <TableCellLink
                  href={`/status-pages/${statusPage.id}/components`}
                  value={component.name}
                />
              ),
            });
            arr.push({
              label: "Type",
              value: component.type,
              isNested: true,
            });
            return arr;
          }),
        },
      ]}
      footerButton={{
        onClick: () =>
          typeof window !== "undefined" &&
          window.open(getPageUrl(statusPage), "_blank"),
        children: (
          <>
            <ExternalLink />
            <Text>Visit Status Page</Text>
          </>
        ),
      }}
    />
  );
}
