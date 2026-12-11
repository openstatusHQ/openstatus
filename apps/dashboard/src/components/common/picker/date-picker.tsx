import { Calendar as CalendarIcon } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { cn } from "@openstatus/ui/lib/utils";

/** The trigger of a date-only popover; `empty` mutes a placeholder. For date and time use `DateTimePicker`. */
export function DatePickerButton({
  className,
  empty = false,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { empty?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn(
        "w-full pl-3 text-left font-normal",
        empty && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
    </Button>
  );
}

export function DatePickerContent({
  className,
  align = "start",
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      className={cn("pointer-events-auto w-auto p-0", className)}
      align={align}
      {...props}
    />
  );
}
