import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { cva } from "class-variance-authority";

import {
  type MonitorHealth,
  getMonitorHealth,
  monitorHealthConfig,
} from "@/data/monitors.client";

const dotVariants = cva("relative inline-flex size-2.5 rounded-full", {
  variants: {
    health: {
      inactive: "bg-muted-foreground/70",
      maintenance: "bg-info",
      active: "bg-success",
      degraded: "bg-warning",
      error: "bg-destructive",
    } satisfies Record<MonitorHealth, string>,
  },
});

export function MonitorStatusDot({
  monitor,
  label,
  className,
}: {
  monitor: Parameters<typeof getMonitorHealth>[0];
  /** Overrides the default tooltip text */
  label?: React.ReactNode;
  className?: string;
}) {
  const health = getMonitorHealth(monitor);
  const text = label ?? monitorHealthConfig[health].label;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* focusable so keyboard users can open the tooltip */}
        <span
          data-slot="monitor-status-dot"
          data-health={health}
          tabIndex={0}
          className={cn("relative inline-flex", className)}
        >
          {health === "active" ? (
            <span className="bg-success/80 absolute inline-flex size-full animate-ping rounded-full opacity-75" />
          ) : null}
          <span className={dotVariants({ health })} />
          <span className="sr-only">{text}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
