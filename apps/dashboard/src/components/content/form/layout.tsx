import { FormItem } from "@openstatus/ui/components/ui/form";
import { SelectTrigger } from "@openstatus/ui/components/ui/select";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { cn } from "@openstatus/ui/lib/utils";

const FORM_LAYOUT = {
  none: "",
  grid: "grid gap-4",
  "grid-tight": "grid gap-2",
  "grid-2": "grid gap-4 sm:grid-cols-2",
  "grid-3": "grid gap-4 sm:grid-cols-3",
} as const;

/** The `<form>` element of a feature form. */
export function FormRoot({
  className,
  layout = "grid",
  ...props
}: React.ComponentProps<"form"> & { layout?: keyof typeof FORM_LAYOUT }) {
  return (
    <form
      data-slot="form-root"
      className={cn(
        FORM_LAYOUT[layout],
        "in-data-[slot=form-sheet-body]:my-4",
        className,
      )}
      {...props}
    />
  );
}

const ITEM_SPAN = {
  "2": "col-span-2",
  "sm:2": "sm:col-span-2",
  full: "col-span-full",
  "sm:full": "sm:col-span-full",
} as const;

const ITEM_LAYOUT = {
  column: "flex flex-col",
  row: "flex flex-row items-center justify-between",
  "row-start": "flex flex-row items-start",
} as const;

/** A `FormItem` placed in the grid of a `FormCardContent`. */
export function FormCardItem({
  className,
  span,
  layout,
  shrink,
  ...props
}: React.ComponentProps<typeof FormItem> & {
  span?: keyof typeof ITEM_SPAN;
  layout?: keyof typeof ITEM_LAYOUT;
  /** Let a truncating control shrink below its content width. */
  shrink?: boolean;
}) {
  return (
    <FormItem
      className={cn(
        span && ITEM_SPAN[span],
        layout && ITEM_LAYOUT[layout],
        shrink && "min-w-0",
        className,
      )}
      {...props}
    />
  );
}

/** A textarea that opens at four lines, for a sentence or two. */
export function TextareaTall({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return <Textarea className={cn("min-h-24", className)} {...props} />;
}

export function SelectTriggerFull({
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return <SelectTrigger className={cn("w-full", className)} {...props} />;
}
