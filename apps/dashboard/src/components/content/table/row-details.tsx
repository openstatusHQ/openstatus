import { cn } from "@openstatus/ui/lib/utils";

/** The expanded panel under a table row. */
export function RowDetails({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="row-details"
      className={cn("bg-muted/30 p-4", className)}
      {...props}
    />
  );
}

export function RowDetailsSection({
  wide,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Two of the panel's three columns. */
  wide?: boolean;
}) {
  return (
    <div
      data-slot="row-details-section"
      className={cn("flex flex-col gap-2", wide && "col-span-2", className)}
      {...props}
    />
  );
}

export function RowDetailsTitle({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="row-details-title"
      className={cn(
        "text-muted-foreground text-xs font-medium tracking-wider uppercase",
        className,
      )}
      {...props}
    />
  );
}

/** A `dl` of `CopyRow`s. */
export function RowDetailsList({
  className,
  ...props
}: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="row-details-list"
      className={cn("flex flex-col gap-1.5", className)}
      {...props}
    />
  );
}
