import { Check, Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { SelectItem } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
// the bare primitive: the styled trigger would add its own chrome and chevron
import { SelectTrigger } from "@radix-ui/react-select";

/** A control that reads as an underlined word of the sentence around it. */
export function InlineControlButton({
  className,
  capitalize,
  ...props
}: React.ComponentProps<typeof Button> & { capitalize?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "decoration-border hover:decoration-foreground data-[state=open]:decoration-foreground h-auto rounded-md px-1 py-0 text-[length:inherit] leading-[inherit] font-medium underline underline-offset-3 hover:bg-transparent dark:hover:bg-transparent",
        capitalize && "capitalize",
        className,
      )}
      {...props}
    />
  );
}

export function InlineSelectTrigger(
  props: React.ComponentProps<typeof InlineControlButton>,
) {
  return (
    <SelectTrigger asChild>
      <InlineControlButton {...props} />
    </SelectTrigger>
  );
}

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
        capitalize && "capitalize",
        "data-[locked=true]:opacity-70",
        className,
      )}
      {...props}
    />
  );
}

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

/** Trailing check of a multi-select row; keeps its slot while unchecked. */
export function InlineCommandCheck({ checked }: { checked: boolean }) {
  return (
    <Check className={cn("ml-auto", checked ? "opacity-100" : "opacity-0")} />
  );
}
