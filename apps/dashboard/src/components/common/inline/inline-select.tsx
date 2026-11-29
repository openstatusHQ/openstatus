import { Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { SelectItem } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
// the bare primitive: the styled trigger would add its own chrome and chevron
import { SelectTrigger } from "@radix-ui/react-select";

/** A control that reads as an underlined word of the sentence around it. */
export function InlineTrigger({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "decoration-border hover:decoration-foreground data-[state=open]:decoration-foreground h-auto rounded-md px-1 py-0 text-[length:inherit] leading-[inherit] font-medium underline underline-offset-3 hover:bg-transparent dark:hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

export function InlineSelectTrigger(
  props: React.ComponentProps<typeof InlineTrigger>,
) {
  return (
    <SelectTrigger asChild>
      <InlineTrigger {...props} />
    </SelectTrigger>
  );
}

/** `locked` dims the item and shows a lock where the check would be. */
export function InlineSelectItem({
  locked = false,
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectItem> & { locked?: boolean }) {
  return (
    <SelectItem
      data-locked={locked}
      className={cn("data-[locked=true]:opacity-70", className)}
      {...props}
    >
      {children}
      {/* children sit inside ItemText, so take the indicator's slot instead of ml-auto */}
      {locked ? <Lock className="absolute right-2" /> : null}
    </SelectItem>
  );
}
