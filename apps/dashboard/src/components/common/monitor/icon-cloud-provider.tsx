import { Globe } from "@openstatus/icons";
import { Fly, GoogleCloud, Koyeb, Railway } from "@openstatus/icons/brand";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";

export function IconCloudProvider({
  provider,
  size,
  tone,
  nudge,
  className: classNameProp,
}: React.ComponentProps<"svg"> & {
  provider: string;
  size?: "sm";
  tone?: "muted";
  /** Sits on the first text line of a wrapping row. */
  nudge?: boolean;
}) {
  const className = cn(
    size === "sm" && "size-3 shrink-0",
    tone === "muted" && "text-muted-foreground",
    nudge && "mt-0.5",
    classNameProp,
  );
  switch (provider) {
    case "fly":
      return <Fly className={cn("size-4", className)} />;
    case "koyeb":
      return <Koyeb className={cn("size-4", className)} />;
    case "railway":
      return <Railway className={cn("size-4", className)} />;
    case "gcp":
      return <GoogleCloud className={cn("size-4", className)} />;
    default:
      return <Globe className={cn("size-4", className)} />;
  }
}

export function IconCloudProviderTooltip(
  props: React.ComponentProps<typeof IconCloudProvider>,
) {
  const label = props.provider === "gcp" ? "Google Cloud" : props.provider;
  return (
    <TooltipProvider>
      <Tooltip delayDuration={0}>
        <TooltipTrigger
          type="button"
          className="focus-visible:border-ring focus-visible:ring-ring/50 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-offset-2"
        >
          <IconCloudProvider {...props} />
        </TooltipTrigger>
        <TooltipContent className="capitalize">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
