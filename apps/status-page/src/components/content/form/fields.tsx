"use client";

import { StatusBlankContainer } from "@openstatus/ui/components/blocks/status-blank";
import { FormItem, FormLabel } from "@openstatus/ui/components/ui/form";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { cn } from "@openstatus/ui/lib/utils";

/** The `<form>` element of a feature form; `stacked` lays its fields out in a column. */
export function FormRoot({
  className,
  stacked = false,
  ...props
}: React.ComponentProps<"form"> & { stacked?: boolean }) {
  return (
    <form
      data-slot="form-root"
      className={cn(stacked && "flex flex-col gap-2", className) || undefined}
      {...props}
    />
  );
}

const INDENT = {
  none: "",
  inset: "px-4",
  nested: "pl-6",
} as const;

/** A checkbox and its label on one line. */
export function FormCheckboxItem({
  className,
  indent = "none",
  ...props
}: React.ComponentProps<typeof FormItem> & { indent?: keyof typeof INDENT }) {
  return (
    <FormItem
      className={cn("flex items-center gap-2", INDENT[indent], className)}
      {...props}
    />
  );
}

export function FormCheckboxGroup({
  className,
  indent = "none",
  ...props
}: React.ComponentProps<"div"> & { indent?: "none" | "inset" }) {
  return (
    <div
      data-slot="form-checkbox-group"
      className={cn("flex flex-col gap-2", INDENT[indent], className)}
      {...props}
    />
  );
}

/** A bordered, scrolling box for a long list of options. */
export function FormOptionsBox({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-options-box"
      className={cn(
        "border-border bg-muted flex max-h-56 flex-col gap-2 overflow-y-auto rounded-md border p-2",
        className,
      )}
      {...props}
    />
  );
}

export function FormLabelHidden({
  className,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return <FormLabel className={cn("sr-only", className)} {...props} />;
}

export function FormSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return <Separator className={cn("my-2", className)} {...props} />;
}

export function FormBlank({
  className,
  ...props
}: React.ComponentProps<typeof StatusBlankContainer>) {
  return <StatusBlankContainer className={cn("px-4", className)} {...props} />;
}
