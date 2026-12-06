import type { StatusReportStatus } from "@openstatus/db/src/schema";
import { SelectItem, SelectTrigger } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";

import { colors } from "@/data/status-report-updates.client";

/** A select trigger in the colour of the status it shows. */
export function StatusReportSelectTrigger({
  className,
  status,
  ...props
}: React.ComponentProps<typeof SelectTrigger> & {
  status: StatusReportStatus;
}) {
  return (
    <SelectTrigger
      size="sm"
      className={cn(colors[status], "font-mono capitalize", className)}
      {...props}
    />
  );
}

export function StatusReportSelectItem({
  className,
  status,
  children = status,
  ...props
}: Omit<React.ComponentProps<typeof SelectItem>, "value"> & {
  status: StatusReportStatus;
}) {
  return (
    <SelectItem
      value={status}
      className={cn(colors[status], "font-mono capitalize", className)}
      {...props}
    >
      {children}
    </SelectItem>
  );
}
