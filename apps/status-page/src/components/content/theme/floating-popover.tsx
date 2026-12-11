"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  PopoverContent,
  PopoverTrigger,
} from "@openstatus/ui/components/ui/popover";
import { cn } from "@openstatus/ui/lib/utils";

export function FloatingPopover({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover"
      dir="ltr"
      className={cn("fixed right-4 bottom-4 z-50", className)}
      {...props}
    />
  );
}

export function FloatingPopoverTrigger({
  className,
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <PopoverTrigger asChild>
      <Button
        size="icon"
        className={cn(
          "size-12 rounded-full data-[variant=secondary]:border",
          className,
        )}
        {...props}
      >
        {children}
        <span className="sr-only">{label}</span>
      </Button>
    </PopoverTrigger>
  );
}

export function FloatingPopoverContent({
  className,
  align = "end",
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      align={align}
      className={cn("w-80 p-0", className)}
      {...props}
    />
  );
}

export function FloatingPopoverBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover-body"
      className={cn("flex flex-col gap-4 p-4", className)}
      {...props}
    />
  );
}

export function FloatingPopoverHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

export function FloatingPopoverTitle({
  className,
  ...props
}: React.ComponentProps<"h4">) {
  return (
    <h4
      data-slot="floating-popover-title"
      className={cn("leading-none font-medium", className)}
      {...props}
    />
  );
}

export function FloatingPopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="floating-popover-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

/** A label above its control, with an optional hint below. */
export function FloatingPopoverField({
  className,
  label,
  htmlFor,
  description,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  label: React.ReactNode;
  htmlFor?: string;
  description?: React.ReactNode;
}) {
  return (
    <div
      data-slot="floating-popover-field"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    >
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {description ? (
        <p className="text-muted-foreground text-xs">{description}</p>
      ) : null}
    </div>
  );
}

export function FloatingPopoverCard({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover-card"
      className={cn(
        "border-border flex items-center justify-between gap-2 rounded-md border px-3 py-2",
        className,
      )}
      {...props}
    />
  );
}

export function FloatingPopoverCardContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover-card-content"
      className={cn("min-w-0", className)}
      {...props}
    />
  );
}

export function FloatingPopoverFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="floating-popover-footer"
      className={cn("flex flex-col p-4", className)}
      {...props}
    />
  );
}
