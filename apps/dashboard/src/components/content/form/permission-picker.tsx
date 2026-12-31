import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { RadioGroupItem } from "@openstatus/ui/components/ui/radio-group";
import { cn } from "@openstatus/ui/lib/utils";

/** A preset of a permission picker: a bordered label whose border marks the checked radio. */
export function PermissionPreset({
  className,
  ...props
}: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="permission-preset"
      className={cn(
        "hover:bg-muted/40 has-[[aria-checked=true]]:border-primary flex cursor-pointer items-start gap-3 rounded-md border p-3",
        className,
      )}
      {...props}
    />
  );
}

/** Sits on the first text line of its `PermissionPreset`. */
export function PermissionPresetRadio({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupItem>) {
  return <RadioGroupItem className={cn("mt-1", className)} {...props} />;
}

/** Rows of a resource with a read, a draft and a write column. */
export function PermissionGrid({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="permission-grid"
      className={cn(
        "grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-6 gap-y-2 rounded-md border p-3",
        className,
      )}
      {...props}
    />
  );
}

export function PermissionGridLabel({
  className,
  ...props
}: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="permission-grid-label"
      className={cn("text-sm font-medium", className)}
      {...props}
    />
  );
}

export function PermissionGridHint({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="permission-grid-hint"
      className={cn(
        "text-muted-foreground ml-2 text-xs font-normal",
        className,
      )}
      {...props}
    />
  );
}

export function PermissionGridCheckbox({
  className,
  ...props
}: React.ComponentProps<typeof Checkbox>) {
  return (
    <Checkbox className={cn("justify-self-center", className)} {...props} />
  );
}
