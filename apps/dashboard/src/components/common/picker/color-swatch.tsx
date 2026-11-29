import { FormItem } from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { cn } from "@openstatus/ui/lib/utils";

/** Pads the swatch so it lines up with a text input beside it. */
export function ColorSwatchItem({
  className,
  ...props
}: React.ComponentProps<typeof FormItem>) {
  return <FormItem className={cn("p-1", className)} {...props} />;
}

/** A native colour input drawn as a round swatch of its value. */
export function ColorSwatchInput({
  className,
  value,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type" | "style" | "value"> & {
  value: string;
}) {
  return (
    <Input
      type="color"
      className={cn("size-7 overflow-hidden rounded-full p-0", className)}
      style={{ backgroundColor: value }}
      value={value}
      {...props}
    />
  );
}
