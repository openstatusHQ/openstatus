import { StatusBannerTabsTrigger } from "@openstatus/ui/components/blocks/status-banner";
import { StatusBlankTitle } from "@openstatus/ui/components/blocks/status-blank";
import {
  StatusComponentLatencySkeleton,
  StatusComponentTitle,
} from "@openstatus/ui/components/blocks/status-component";
import { StatusEventTitle } from "@openstatus/ui/components/blocks/status-events";
import { StatusContent } from "@openstatus/ui/components/blocks/status-layout";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

import { Link } from "@/components/common/link";

const CONTENT_GAP = { "5": "gap-5", "6": "gap-6" } as const;

export function StatusContentStack({
  gap,
  className,
  ...props
}: React.ComponentProps<typeof StatusContent> & {
  gap: keyof typeof CONTENT_GAP;
}) {
  return (
    <StatusContent className={cn(CONTENT_GAP[gap], className)} {...props} />
  );
}

/** A title with an inline mark next to it, like the resolved check. */
export function StatusEventTitleInline({
  className,
  ...props
}: React.ComponentProps<typeof StatusEventTitle>) {
  return (
    <StatusEventTitle
      className={cn("inline-flex gap-1", className)}
      {...props}
    />
  );
}

export function StatusEventTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("gap-4", className)} {...props} />;
}

const blankResultTitleVariants = cva("", {
  variants: {
    tone: { destructive: "text-destructive", success: "text-success" },
  },
});

export function StatusBlankResultTitle({
  tone,
  className,
  ...props
}: React.ComponentProps<typeof StatusBlankTitle> &
  VariantProps<typeof blankResultTitleVariants>) {
  return (
    <StatusBlankTitle
      className={cn(blankResultTitleVariants({ tone }), className)}
      {...props}
    />
  );
}

/** A banner tab that rounds the corner it shares with the tab list. */
export function StatusBannerTabsEdgeTrigger({
  first,
  last,
  className,
  ...props
}: React.ComponentProps<typeof StatusBannerTabsTrigger> & {
  first?: boolean;
  last?: boolean;
}) {
  return (
    <StatusBannerTabsTrigger
      className={cn(
        first && "rounded-tl-lg",
        last && "rounded-tr-lg",
        className,
      )}
      {...props}
    />
  );
}

export function StatusLatencyLink({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "variant">) {
  return (
    <Link
      variant="unstyled"
      className={cn("shrink-0 rounded-md focus-visible:ring-inset", className)}
      {...props}
    />
  );
}

export function StatusLatencyLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="status-latency-label"
      className={cn("text-muted-foreground/70 max-sm:sr-only", className)}
      {...props}
    />
  );
}

/** A monitor name that wraps to two lines on phones instead of truncating. */
export function StatusMonitorTitle({
  className,
  ...props
}: React.ComponentProps<typeof StatusComponentTitle>) {
  return (
    <StatusComponentTitle
      className={cn(
        "max-sm:line-clamp-2 max-sm:wrap-break-word max-sm:whitespace-normal",
        className,
      )}
      {...props}
    />
  );
}

export function StatusLatencySkeleton({
  className,
  ...props
}: React.ComponentProps<typeof StatusComponentLatencySkeleton>) {
  return (
    <StatusComponentLatencySkeleton
      className={cn("shrink-0", className)}
      {...props}
    />
  );
}

export function StatusMonitorCard({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-monitor-card"
      className={cn(
        "group hover:border-border/50 hover:bg-muted/50 -mx-3 -my-2 flex flex-col gap-2 rounded-lg border border-transparent px-3 py-2",
        className,
      )}
      {...props}
    />
  );
}

/** A plain link around a hoverable card: no focus ring of its own, no embed handling. */
export function StatusCardLink({
  className,
  prefetch = false,
  ...props
}: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      className={cn("rounded-lg", className)}
      prefetch={prefetch}
      {...props}
    />
  );
}
