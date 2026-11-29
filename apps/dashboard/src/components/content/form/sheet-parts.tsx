import { cn } from "@openstatus/ui/lib/utils";

import { EmptyStateContainer } from "@/components/content/layout/empty-state";

/** A control above the sheet body, such as the picker that scopes the form. */
export function FormSheetSection({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-sheet-section"
      className={cn("grid gap-1.5 px-4 py-4", className)}
      {...props}
    />
  );
}

export function FormSheetNotice({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="form-sheet-notice"
      className={cn("text-warning px-4 py-4 text-sm", className)}
      {...props}
    />
  );
}

/** Stands in for the sheet body while there is no form to show. */
export function FormSheetEmpty({
  className,
  ...props
}: React.ComponentProps<typeof EmptyStateContainer>) {
  return <EmptyStateContainer className={cn("m-4", className)} {...props} />;
}
