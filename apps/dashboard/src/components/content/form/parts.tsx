import { Check, Expand } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { FormItem, FormLabel } from "@openstatus/ui/components/ui/form";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import {
  RadioGroup,
  RadioGroupItem,
} from "@openstatus/ui/components/ui/radio-group";
import { cn } from "@openstatus/ui/lib/utils";

export function FormLabelHidden({
  className,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return <FormLabel className={cn("sr-only", className)} {...props} />;
}

/** A checkbox and its label on one line. */
export function FormCheckboxItem({
  className,
  ...props
}: React.ComponentProps<typeof FormItem>) {
  return <FormItem className={cn("flex items-center", className)} {...props} />;
}

/** The label of a checkbox option; `mono` for codes and machine names. */
export function FormOptionLabel({
  className,
  mono = false,
  ...props
}: React.ComponentProps<typeof FormLabel> & { mono?: boolean }) {
  return (
    <FormLabel
      className={cn(
        "text-sm font-normal",
        mono && "w-full truncate font-mono",
        className,
      )}
      {...props}
    />
  );
}

/** Secondary text inside a `FormOptionLabel`, on the label's line height. */
export function FormOptionDetail({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="form-option-detail"
      className={cn(
        "text-muted-foreground truncate text-xs leading-[inherit] font-normal",
        className,
      )}
      {...props}
    />
  );
}

/** A "(2/6)" counter next to a group label. */
export function FormLabelCount({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="form-label-count"
      className={cn(
        "text-muted-foreground/70 align-baseline font-mono text-xs font-normal tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

export function FormSelectAll({
  className,
  allSelected = false,
  children = "Select all",
  ...props
}: React.ComponentProps<typeof Button> & { allSelected?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      className={cn(allSelected && "text-muted-foreground", className)}
      {...props}
    >
      {children}
    </Button>
  );
}

const RADIO_CARDS_COLS = {
  "4": "sm:grid-cols-4",
  "6": "sm:grid-cols-3 lg:grid-cols-6",
} as const;

/** A radio group whose options are bordered cards. */
export function FormRadioCards({
  className,
  cols,
  ...props
}: React.ComponentProps<typeof RadioGroup> & {
  cols: keyof typeof RADIO_CARDS_COLS;
}) {
  return (
    <RadioGroup
      className={cn(
        "grid grid-cols-2 gap-4",
        RADIO_CARDS_COLS[cols],
        className,
      )}
      {...props}
    />
  );
}

export function FormRadioCard({
  className,
  dimmed = false,
  ...props
}: React.ComponentProps<typeof FormItem> & { dimmed?: boolean }) {
  return (
    <FormItem
      className={cn(
        "border-input has-aria-[invalid=true]:border-destructive has-data-[state=checked]:border-primary/50 has-focus-visible:border-ring has-focus-visible:ring-ring/50 relative flex cursor-pointer flex-row items-center gap-3 rounded-md border px-2 py-3 text-center shadow-xs transition-[color,box-shadow] outline-none has-focus-visible:ring-[3px]",
        dimmed && "pointer-events-none opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function FormRadioCardInput({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupItem>) {
  return <RadioGroupItem className={cn("sr-only", className)} {...props} />;
}

/** Its `after` pseudo-element makes the whole card the click target. */
export function FormRadioCardLabel({
  className,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return (
    <FormLabel
      className={cn(
        "text-foreground cursor-pointer text-xs leading-none font-medium after:absolute after:inset-0",
        className,
      )}
      {...props}
    />
  );
}

/** The "Missing an option? Contact us" line under a `FormRadioCards` grid. */
export function FormRadioCardsContact({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-radio-cards-contact"
      className={cn("text-muted-foreground col-span-full text-xs", className)}
      {...props}
    >
      {children} <a href="mailto:ping@openstatus.dev">Contact us</a>
    </div>
  );
}

/** Muted help text spanning the grid of a `FormCardContent`. */
export function FormHint({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-hint"
      className={cn("text-muted-foreground col-span-full text-sm", className)}
      {...props}
    />
  );
}

export function FormHintList({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="form-hint-list"
      className={cn("list-inside list-disc", className)}
      {...props}
    />
  );
}

export function FormSuccessMessage({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-success-message"
      className={cn("text-sm font-medium text-green-600", className)}
      {...props}
    />
  );
}

/** A labelled checkbox in a grid row of inputs; the padding is the label height plus gap, so it sits on the input line. */
export function FormCheckLineItem({
  className,
  ...props
}: React.ComponentProps<typeof FormItem>) {
  return <FormItem className={cn("sm:pt-5.5", className)} {...props} />;
}

export function FormCheckLine({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-check-line"
      className={cn("flex items-center gap-2 sm:h-9", className)}
      {...props}
    />
  );
}

const COMBOBOX_WIDTH = {
  full: "",
  md: "sm:max-w-md",
  shrink: "min-w-0",
} as const;

/** The outline button of a popover combobox, with its chevron; `empty` mutes a placeholder. */
export function FormComboboxTrigger({
  className,
  empty = false,
  weight = "medium",
  width = "full",
  children,
  ...props
}: React.ComponentProps<typeof Button> & {
  empty?: boolean;
  weight?: "medium" | "normal";
  width?: keyof typeof COMBOBOX_WIDTH;
}) {
  return (
    <Button
      variant="outline"
      role="combobox"
      className={cn(
        "w-full justify-between",
        weight === "normal" && "font-normal",
        COMBOBOX_WIDTH[width],
        empty && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <Expand className="ml-2 size-4 shrink-0 opacity-50" />
    </Button>
  );
}

const COMBOBOX_CONTENT_WIDTH = {
  trigger: "w-(--radix-popover-trigger-width)",
  default: "",
} as const;

/** The popover of a combobox, as wide as its trigger unless `width="default"`. */
export function FormComboboxContent({
  className,
  width = "trigger",
  ...props
}: React.ComponentProps<typeof PopoverContent> & {
  width?: keyof typeof COMBOBOX_CONTENT_WIDTH;
}) {
  return (
    <PopoverContent
      className={cn(COMBOBOX_CONTENT_WIDTH[width], "p-0", className)}
      {...props}
    />
  );
}

const COMBOBOX_CHECK_SIDE = {
  start: "mr-2",
  end: "ml-auto",
} as const;

/** The check of a combobox or command item, trailing unless `side="start"`; invisible until `selected`. */
export function FormComboboxCheck({
  selected,
  side = "end",
}: {
  selected: boolean;
  side?: keyof typeof COMBOBOX_CHECK_SIDE;
}) {
  return (
    <Check
      aria-hidden
      className={cn(
        COMBOBOX_CHECK_SIDE[side],
        "size-4",
        selected ? "opacity-100" : "opacity-0",
      )}
    />
  );
}
