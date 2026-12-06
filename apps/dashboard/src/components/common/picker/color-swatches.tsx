import { cn } from "@openstatus/ui/lib/utils";

/** A row of overlapping colour dots, e.g. the palette of a theme. */
export function ColorSwatches({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="color-swatches"
      className={cn("flex shrink-0 items-center -space-x-1", className)}
      {...props}
    />
  );
}

export function ColorSwatch({ color }: { color: string | undefined }) {
  return (
    <span
      data-slot="color-swatch"
      aria-hidden
      className="border-border ring-background size-3 rounded-full border ring-1"
      style={{ background: color }}
    />
  );
}
