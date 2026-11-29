"use client";

import { StatusBlankAction } from "@openstatus/ui/components/blocks/status-blank";
import { StatusFeed as BlockStatusFeed } from "@openstatus/ui/components/blocks/status-feed";
import { useExtracted } from "next-intl";

import { usePathnamePrefix } from "../../hooks/use-pathname-prefix";
import { Link } from "../common/link";
import { ProcessMessage } from "../content/process-message";
import { StatusBlankLink } from "../content/status/blank";

const renderMarkdownMessage = (message: string) => (
  <ProcessMessage value={message} />
);

export function StatusFeed({
  statusReports = [],
  maintenances = [],
  ...props
}: Omit<
  React.ComponentProps<typeof BlockStatusFeed>,
  | "renderEvent"
  | "renderReportMessage"
  | "renderMaintenanceMessage"
  | "footer"
  | "emptyAction"
>) {
  const prefix = usePathnamePrefix();
  const t = useExtracted();
  const eventsHref = `${prefix ? `/${prefix}` : ""}/events`;

  return (
    <BlockStatusFeed
      statusReports={statusReports}
      maintenances={maintenances}
      renderReportMessage={renderMarkdownMessage}
      renderMaintenanceMessage={renderMarkdownMessage}
      renderEvent={(event, content) => (
        <Link
          variant="card"
          href={`${prefix ? `/${prefix}` : ""}/events/${event.type}/${event.data.id}`}
        >
          {content}
        </Link>
      )}
      emptyAction={
        <StatusBlankAction>
          <Link href={eventsHref}>{t("View events history")}</Link>
        </StatusBlankAction>
      }
      footer={
        <StatusBlankLink placement="footer" href={eventsHref}>
          {t("View events history")}
        </StatusBlankLink>
      }
      {...props}
    />
  );
}
