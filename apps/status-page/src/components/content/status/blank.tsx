"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

import { Link } from "@/components/common/link";

export {
  StatusBlankContainer,
  StatusBlankTitle,
  StatusBlankDescription,
  StatusBlankContent,
  StatusBlankReport,
  StatusBlankMonitor,
  StatusBlankPage,
  StatusBlankPageHeader,
  StatusBlankMonitorUptime,
  StatusBlankReportUpdate,
  StatusBlankOverlay,
  StatusBlankAction,
  StatusBlankEvents,
  StatusBlankMonitors,
} from "@openstatus/ui/components/blocks/status-blank";

const PLACEMENT = {
  inline: "",
  footer: "mx-auto mt-4",
} as const;

/** Outlined Button-as-Link CTA for empty states and the feed footer. */
export function StatusBlankLink({
  children,
  className,
  href,
  placement = "inline",
  ...props
}: React.ComponentProps<typeof Button> & {
  href: string;
  placement?: keyof typeof PLACEMENT;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("text-foreground", PLACEMENT[placement], className)}
      asChild
      {...props}
    >
      <Link variant="unstyled" href={href}>
        {children}
      </Link>
    </Button>
  );
}
