import { cn } from "@openstatus/ui/lib/utils";

const VARIANT = {
  plain: "",
  chip: "bg-muted rounded-md px-1 py-0.5",
  // Geist Mono merges "--" into one long-dash glyph
  literal: "[font-variant-ligatures:none]",
  muted: "font-commit-mono text-foreground/70",
} as const;

/** A code term inside a sentence. For a copyable block use `Code`. */
export function InlineCode({
  children,
  className,
  variant = "plain",
  size,
  ...props
}: React.ComponentProps<"code"> & {
  variant?: keyof typeof VARIANT;
  size?: "xs";
}) {
  return (
    <code
      data-slot="inline-code"
      className={
        cn(VARIANT[variant], size === "xs" && "text-xs", className) || undefined
      }
      {...props}
    >
      {children}
    </code>
  );
}
