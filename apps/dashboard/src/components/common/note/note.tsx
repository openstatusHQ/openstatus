import { Close } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

const noteVariants = cva(
  [
    "flex items-center gap-2 rounded-lg border [&_strong]:font-semibold [&>svg]:shrink-0 [&>svg]:text-current",
    // on mobile, an action button drops below the text instead of squeezing it
    "max-sm:has-[>[data-slot=note-button]]:grid max-sm:has-[>[data-slot=note-button]]:grid-cols-[auto_minmax(0,1fr)] max-sm:has-[>[data-slot=note-button]]:has-[>[data-slot=note-button-close]]:grid-cols-[auto_minmax(0,1fr)_auto]",
  ],
  {
    variants: {
      variant: {
        default: "border-border",
        ghost: "border-none bg-transparent",
      },
      color: {
        default: "text-foreground bg-sidebar",
        warning: "text-warning border-warning/50 bg-warning/5",
        error: "text-destructive border-destructive/50 bg-destructive/5",
        success: "text-success border-success/50 bg-success/5",
        info: "text-info border-info/50 bg-info/5",
      },
      size: {
        default: "px-3 py-2 text-base [&>svg]:size-4",
        sm: "px-2.5 py-1.5 text-sm [&>svg]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      color: "default",
      size: "default",
    },
  },
);

export function Note({
  children,
  className,
  variant = "default",
  color = "default",
  size = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof noteVariants>) {
  return (
    <div
      data-variant={variant}
      className={cn(noteVariants({ variant, color, size, className }))}
      {...props}
    >
      {children}
    </div>
  );
}

/** Outline: a note never holds the view's one primary button. */
export function NoteButton({
  children,
  className,
  variant = "outline",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      size="sm"
      variant={variant}
      className={cn(
        // 28px, the height of a tab or a chip: a note is an aside, and its
        // buttons stay under the page's own
        "-mr-1 ml-auto h-7 shrink-0 px-2.5 max-sm:col-start-2 max-sm:row-start-2 max-sm:mx-0 max-sm:justify-self-start pointer-coarse:h-11",
        className,
      )}
      {...props}
      // after the spread: an asChild trigger (e.g. DialogTrigger) would overwrite it
      data-slot="note-button"
    >
      {children}
    </Button>
  );
}

export function NoteButtonClose({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children">) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Close"
      className={cn(
        "text-muted-foreground -mr-1 size-7 shrink-0 pointer-coarse:size-11",
        className,
      )}
      {...props}
      data-slot="note-button-close"
    >
      <Close />
    </Button>
  );
}
