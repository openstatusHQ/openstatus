import { formatRegionCode, type getRegionInfo } from "@openstatus/regions";
import { cn } from "@openstatus/ui/lib/utils";

import { IconCloudProvider } from "@/components/common/monitor/icon-cloud-provider";

/** Provider icon, code and location; `data-empty` mutes a region without data. */
export function RegionLabel({
  region,
  compact,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  region: ReturnType<typeof getRegionInfo>;
  /** City only and a capped width, to fit a table column. */
  compact?: boolean;
}) {
  return (
    <div
      data-slot="region-label"
      className={cn(
        "flex items-center gap-1",
        compact && "data-[empty=true]:text-muted-foreground max-w-56",
        className,
      )}
      {...props}
    >
      {/* codes repeat across providers (fly fra, koyeb fra) */}
      <IconCloudProvider provider={region.provider} size="sm" tone="muted" />
      <span className="max-w-[90px] shrink-0 truncate font-mono">
        {formatRegionCode(region.code)}
      </span>
      <span
        className={cn(
          "text-muted-foreground ml-1 truncate font-sans",
          compact && "hidden sm:inline",
        )}
      >
        {compact ? region.location.split(",")[0] : region.location}
      </span>
    </div>
  );
}
