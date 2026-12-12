import { Badge } from "@openstatus/ui/components/ui/badge";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

export function StatusMonitorTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("gap-6", className)} {...props} />;
}

export function StatusMonitorTabsList({
  className,
  cols,
  ...props
}: React.ComponentProps<typeof TabsList> & {
  /** Equal-width triggers in a grid instead of a flex row. */
  cols?: "3";
}) {
  return (
    <TabsList
      className={cn(
        "flex h-auto min-h-fit w-full items-stretch",
        cols === "3" && "grid grid-cols-3",
        className,
      )}
      {...props}
    />
  );
}

export function StatusMonitorTabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      className={cn(
        // h-auto: the stock trigger's percentage height has no definite
        // containing height in this auto-height list, and Safari 17 resolves
        // it against the wrong box, blowing the trigger up past the page.
        "text-foreground dark:text-foreground h-auto min-w-0 flex-1 flex-col items-start gap-0.5",
        className,
      )}
      {...props}
    />
  );
}

export function StatusMonitorTabsTriggerLabel({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div className={cn("w-full truncate text-start", className)} {...props} />
  );
}

export function StatusMonitorTabsTriggerValue({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "text-muted-foreground flex min-h-5 flex-row flex-wrap items-center gap-1 text-start text-xs",
        className,
      )}
      {...props}
    />
  );
}

/** A number range, kept left to right so RTL pages do not reverse it. */
export function StatusMonitorTabsTriggerRange(
  props: React.ComponentProps<"span">,
) {
  return <span dir="ltr" {...props} />;
}

export function StatusMonitorTabsTriggerValueSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return <Skeleton className={cn("h-5 w-24", className)} {...props} />;
}

export function StatusMonitorTabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsContent>) {
  return (
    <TabsContent
      className={cn(
        "focus-visible:border-ring focus-visible:ring-ring/50 flex flex-col gap-2 rounded-lg focus-visible:ring-[3px]",
        className,
      )}
      {...props}
    />
  );
}

export function StatusMonitorTabsTriggerBadge({
  className,
  mono,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "variant"> & { mono?: boolean }) {
  return (
    <Badge
      variant="outline"
      className={cn("py-px text-[10px]", mono && "font-mono", className)}
      {...props}
    />
  );
}
