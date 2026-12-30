import { Label } from "@openstatus/ui/components/ui/label";
import { RadioGroup } from "@openstatus/ui/components/ui/radio-group";
import { cn } from "@openstatus/ui/lib/utils";

export function OptionCardRadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroup>) {
  return <RadioGroup className={cn("grid gap-2", className)} {...props} />;
}

/** A bordered label around a radio item or checkbox, tinted while checked; both set `data-state="checked"`. */
export function OptionCard({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return (
    <Label
      className={cn(
        "hover:bg-muted/50 has-data-[state=checked]:bg-muted/50 flex min-w-0 items-start gap-3 rounded-lg border p-3 font-normal",
        className,
      )}
      {...props}
    />
  );
}

/** Title above description, next to the control. */
export function OptionCardText({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="option-card-text"
      className={cn("flex min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}
