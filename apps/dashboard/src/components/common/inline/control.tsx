import { Lock } from "@openstatus/icons";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { SelectContent, SelectItem } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
import { SelectTrigger } from "@radix-ui/react-select";

import {
  pairActionClassName,
  pairClassName,
} from "@/components/common/inline/pair";
import { Count, RowCheck, RowMeta } from "@/components/common/list/row";

/** A filter chip. The negative margin keeps the label on its container's edge: give siblings a 16px gap. */
export function InlineControlButton({
  className,
  capitalize,
  label,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  /** What is filtered: `Period`, `Tags`. Also names the control. */
  label: string;
  capitalize?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="inline-control"
      className={cn(
        pairClassName,
        pairActionClassName,
        "-mx-1.5 text-sm",
        className,
      )}
      {...props}
    >
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "text-foreground truncate font-mono",
          capitalize && "capitalize",
        )}
      >
        {children}
      </span>
    </button>
  );
}

/** A row of filter chips: 16px apart, since each chip bleeds 6px for its hover fill. */
export function InlineControlGroup({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="inline-control-group"
      className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}
      {...props}
    />
  );
}

/** The primitive trigger around your own button: the styled one adds a border, a chevron and a dark fill. */
export function BareSelectTrigger({ children }: { children: React.ReactNode }) {
  return <SelectTrigger asChild>{children}</SelectTrigger>;
}

export function InlineSelectTrigger(
  props: React.ComponentProps<typeof InlineControlButton>,
) {
  return (
    <BareSelectTrigger>
      <InlineControlButton {...props} />
    </BareSelectTrigger>
  );
}

/** Opens below its chip, on the chip's left edge. Fill it with `InlineSelectItem`s. */
export function InlineSelectContent({
  className,
  ...props
}: Omit<React.ComponentProps<typeof SelectContent>, "position">) {
  return (
    <SelectContent
      position="popper"
      align="start"
      collisionPadding={8}
      className={cn("min-w-48", className)}
      {...props}
    />
  );
}

// The stock item puts its check on the right: here it leads, as in a
// multi-select row, and the text fills the row for an `InlineSelectMeta`.
const selectItemClassName =
  "pr-2 pl-8 *:[span]:first:right-auto *:[span]:first:left-2 *:[span]:last:flex-1";

/** `locked` dims an option the plan does not include; pair it with `InlineSelectItemLock`. */
export function InlineSelectItem({
  className,
  capitalize,
  locked,
  ...props
}: React.ComponentProps<typeof SelectItem> & {
  capitalize?: boolean;
  locked?: boolean;
}) {
  return (
    <SelectItem
      data-locked={locked}
      className={cn(
        selectItemClassName,
        capitalize && "capitalize",
        "data-[locked=true]:opacity-70",
        className,
      )}
      {...props}
    />
  );
}

export { RowMeta as InlineSelectMeta };

/** Children sit inside ItemText, so the lock takes the indicator's slot instead of `ml-auto`. */
export function InlineSelectItemLock() {
  return <Lock className="absolute right-2" />;
}

/** The popover of an inline control holding a `Command` list. */
export function InlineCommandContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      className={cn("relative w-[250px] overflow-hidden p-0", className)}
      {...props}
    />
  );
}

// A multi-select row reads: check, text, then (pushed right) its icon or dot and its count.
export { RowCheck as InlineCommandCheck };

/** The right side of a multi-select row: icon, flag or dot, then the count. */
export function InlineCommandMeta({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      className={cn("ml-auto flex shrink-0 items-center gap-2", className)}
      {...props}
    />
  );
}

/** A facet count; a fixed column so the marks before it line up. */
export function InlineCommandCount({
  children,
}: {
  children: React.ReactNode;
}) {
  return <Count className="min-w-5 text-right">{children}</Count>;
}
