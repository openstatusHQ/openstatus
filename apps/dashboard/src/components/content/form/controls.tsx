import { Button } from "@openstatus/ui/components/ui/button";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { cn } from "@openstatus/ui/lib/utils";
import Image from "next/image";

const CHECKBOX_LABEL_WEIGHT = {
  normal: "",
  medium: "font-medium",
} as const;

/** The label of a `Checkbox` that is not a form field; dims with its disabled peer. */
export function CheckboxLabel({
  className,
  weight = "normal",
  ...props
}: React.ComponentProps<"label"> & {
  weight?: keyof typeof CHECKBOX_LABEL_WEIGHT;
}) {
  return (
    <label
      data-slot="checkbox-label"
      className={cn(
        "text-sm leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        CHECKBOX_LABEL_WEIGHT[weight],
        className,
      )}
      {...props}
    />
  );
}

/** Checkboxes that depend on the one above, indented under it. */
export function CheckboxNested({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="checkbox-nested"
      className={cn("ml-6 flex flex-col gap-2", className)}
      {...props}
    />
  );
}

/** The 36px preview of an uploaded icon. */
export function FormIconPreview({ src, alt }: { src: string; alt: string }) {
  return (
    <div
      data-slot="form-icon-preview"
      className="bg-muted size-[36px] overflow-hidden rounded-md border"
    >
      <Image src={src} width={36} height={36} alt={alt} />
    </div>
  );
}

/** A monospace textarea for declarations; `expanded` lets it grow with its content. */
export function CodeTextarea({
  className,
  expanded = false,
  ...props
}: React.ComponentProps<typeof Textarea> & { expanded?: boolean }) {
  return (
    <Textarea
      className={cn(
        // Geist Mono merges "--" into one long-dash glyph
        "min-h-60 font-mono text-sm [font-variant-ligatures:none]",
        // sizing an empty textarea from its placeholder misplaces the caret
        !expanded && "field-sizing-fixed h-60",
        className,
      )}
      {...props}
    />
  );
}

/** A read-only block of formatted JSON. */
export function JsonPreview({
  className,
  ...props
}: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="json-preview"
      className={cn(
        "bg-muted/50 font-commit-mono rounded-md border px-3 py-2 text-sm",
        className,
      )}
      {...props}
    />
  );
}

/** A secondary action that only fits next to the primary one from `sm` up. */
export function ButtonDesktopOnly({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return <Button className={cn("hidden sm:block", className)} {...props} />;
}
