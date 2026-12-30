import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { cn } from "@openstatus/ui/lib/utils";

export function CodeTextarea({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      // no ligatures: Geist Mono merges "--" into a single long-dash glyph
      className={cn(
        "field-sizing-fixed h-64 font-mono text-xs [font-variant-ligatures:none]",
        className,
      )}
      {...props}
    />
  );
}
