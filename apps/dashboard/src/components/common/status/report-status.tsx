import { cn } from "@openstatus/ui/lib/utils";

import { colors } from "@/data/status-report-updates.client";

/** A status report status as text in its own colour. */
export function StatusReportStatus({
  status,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & { status: string }) {
  return (
    <div
      data-slot="status-report-status"
      className={cn(
        "font-mono capitalize",
        colors[status as keyof typeof colors],
        className,
      )}
      {...props}
    >
      {status}
    </div>
  );
}
