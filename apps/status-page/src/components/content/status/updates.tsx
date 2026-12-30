"use client";

import { StatusUpdatesSection } from "@openstatus/ui/components/blocks/status-updates";
import { Button } from "@openstatus/ui/components/ui/button";
import { TabsContent, TabsList } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

export function StatusUpdatesTabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsList>) {
  return (
    <TabsList
      className={cn("w-full rounded-none border-b", className)}
      {...props}
    />
  );
}

/** Tab panel that stacks a form section above its submit row. */
export function StatusUpdatesFormContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsContent>) {
  return (
    <TabsContent className={cn("flex flex-col gap-2", className)} {...props} />
  );
}

export function StatusUpdatesFormSection({
  className,
  ...props
}: React.ComponentProps<typeof StatusUpdatesSection>) {
  return (
    <StatusUpdatesSection className={cn("py-0 pt-2", className)} {...props} />
  );
}

export function StatusUpdatesSubmit({
  className,
  type = "submit",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <div data-slot="status-updates-submit" className="px-2 pb-2">
      <Button className={cn("w-full", className)} type={type} {...props} />
    </div>
  );
}

export function StatusUpdatesSuccess({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-updates-success"
      className={cn(
        "flex flex-col items-center justify-center gap-1 p-3",
        className,
      )}
      {...props}
    />
  );
}
