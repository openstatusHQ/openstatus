"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@openstatus/ui/components/ui/sheet";
import { cn } from "@openstatus/ui/lib/utils";

// TODO: rename to DataTableViewer?

export function DataTableSheetContent({
  children,
  className,
  width,
  ...props
}: React.ComponentProps<typeof SheetContent> & { width?: "lg" }) {
  return (
    <SheetContent
      className={cn(
        "max-h-screen gap-0",
        width === "lg" && "sm:max-w-lg",
        className,
      )}
      {...props}
    >
      {children}
    </SheetContent>
  );
}

export function DataTableSheetHeader({
  children,
  className,
  inset,
  ...props
}: React.ComponentProps<typeof SheetHeader> & {
  /** `table` lines the title up with the cells of a table below. */
  inset?: "table";
}) {
  return (
    <SheetHeader
      className={cn(
        "bg-background sticky top-0 border-b",
        inset === "table" && "px-2",
        className,
      )}
      {...props}
    >
      {children}
    </SheetHeader>
  );
}

export function DataTableSheetFooter({
  children,
  className,
  ...props
}: React.ComponentProps<typeof SheetFooter>) {
  return (
    <SheetFooter
      className={cn("bg-background sticky bottom-0 border-t", className)}
      {...props}
    >
      {children}
    </SheetFooter>
  );
}

export function DataTableSheetFooterInfo({
  children,
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p className={cn("text-muted-foreground/70 text-xs", className)} {...props}>
      {children}
    </p>
  );
}

export {
  SheetTitle as DataTableSheetTitle,
  SheetDescription as DataTableSheetDescription,
  SheetTrigger as DataTableSheetTrigger,
  Sheet as DataTableSheet,
};
