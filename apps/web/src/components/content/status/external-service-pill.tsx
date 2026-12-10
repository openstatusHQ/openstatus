import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

export type ExternalServicePillProps = {
  indicator: string;
  status: string;
  statusMessage?: string;
  escalated?: boolean;
  className?: string;
};

const ESCALATED_TITLE =
  "This status is raised by user reports; the provider has not reported an issue.";

type PillStyle = {
  label: string;
  className: string;
  dot: string;
  text: string;
  box: string;
};

const MAINTENANCE: PillStyle = {
  label: "Maintenance",
  className: "bg-info/15 text-info border-info/30",
  dot: "bg-info",
  text: "text-info",
  box: "border-info/30 bg-info/5",
};

const INDICATOR_PILLS: Record<string, PillStyle> = {
  none: {
    label: "Operational",
    className: "bg-success/15 text-success border-success/30",
    dot: "bg-success",
    text: "text-success",
    box: "border-success/30 bg-success/5",
  },
  minor: {
    label: "Minor Issue",
    className: "bg-warning/15 text-warning border-warning/30",
    dot: "bg-warning",
    text: "text-warning",
    box: "border-warning/40 bg-warning/5",
  },
  major: {
    label: "Partial Outage",
    className: "bg-destructive/15 text-destructive border-destructive/30",
    dot: "bg-destructive",
    text: "text-destructive",
    box: "border-destructive/30 bg-destructive/5",
  },
  critical: {
    label: "Major Outage",
    className: "bg-destructive/20 text-destructive border-destructive/40",
    dot: "bg-destructive",
    text: "text-destructive",
    box: "border-destructive/30 bg-destructive/5",
  },
};

const UNKNOWN_PILL: PillStyle = {
  label: "Unknown",
  className: "bg-muted text-muted-foreground border-muted-foreground/20",
  dot: "bg-muted-foreground/40",
  text: "text-muted-foreground",
  box: "border-border bg-muted/30",
};

export function getPillStyle(args: {
  indicator: string;
  status: string;
}): PillStyle {
  if (args.status === "under_maintenance") return MAINTENANCE;
  return INDICATOR_PILLS[args.indicator] ?? UNKNOWN_PILL;
}

export function ExternalServicePill({
  indicator,
  status,
  statusMessage,
  escalated,
  className,
}: ExternalServicePillProps) {
  const pill = getPillStyle({ indicator, status });
  const pillSpan = (
    <span
      className={cn(
        "inline-flex items-center rounded-none border px-2.5 py-0.5 text-xs font-medium",
        pill.className,
        className,
      )}
    >
      {pill.label}
    </span>
  );

  const pillWithMessage = statusMessage ? (
    <Tooltip>
      <TooltipTrigger asChild>{pillSpan}</TooltipTrigger>
      <TooltipContent className="rounded-none">{statusMessage}</TooltipContent>
    </Tooltip>
  ) : (
    pillSpan
  );

  if (!escalated) return pillWithMessage;

  return (
    <span className="inline-flex items-center gap-1.5">
      {pillWithMessage}
      <span
        title={ESCALATED_TITLE}
        className="border-warning/30 text-warning inline-flex items-center rounded-none border px-1.5 py-0.5 text-[10px] font-medium tracking-wide uppercase"
      >
        user-reported
      </span>
    </span>
  );
}

const serviceStatusLabelVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap",
  {
    variants: {
      // `right`: label before the square, so squares line up on the row's
      // right edge. `left` (default): square first, aligned on the left.
      align: {
        left: "",
        right: "flex-row-reverse",
      },
    },
    defaultVariants: { align: "left" },
  },
);

export function ServiceStatusLabel({
  indicator,
  status,
  escalated,
  quietWhenOk,
  align,
  className,
}: {
  indicator: string;
  status: string;
  escalated?: boolean;
  // In long lists only problems carry a visible label; "ok" is just the dot.
  quietWhenOk?: boolean;
  className?: string;
} & VariantProps<typeof serviceStatusLabelVariants>) {
  const pill = getPillStyle({ indicator, status });
  const label = escalated ? "User-reported" : pill.label;
  const quiet = quietWhenOk && !escalated && pill.label === "Operational";
  return (
    <span
      className={cn(
        serviceStatusLabelVariants({ align }),
        pill.text,
        className,
      )}
      title={escalated ? ESCALATED_TITLE : undefined}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0", pill.dot)} />
      <span className={quiet ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}
