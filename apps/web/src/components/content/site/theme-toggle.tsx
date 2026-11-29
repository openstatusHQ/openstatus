import { cn } from "../../../lib/utils";

export function ThemeToggleGroup({
  className,
  placeholder,
  ...props
}: React.ComponentProps<"div"> & {
  /** Static cells shown until the theme is known on the client. */
  placeholder?: boolean;
}) {
  return (
    <div
      data-slot="theme-toggle-group"
      className={cn(
        "bg-border [&>*]:bg-background flex items-center gap-px [&>*]:flex [&>*]:flex-1 [&>*]:items-center [&>*]:justify-center [&>*]:px-3 [&>*]:py-2",
        !placeholder &&
          "[&>*]:hover:bg-muted [&>*]:data-[active=true]:bg-muted [&>*]:min-w-0",
        className,
      )}
      {...props}
    />
  );
}

export function ThemeToggleButton({
  active,
  children,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      data-slot="theme-toggle-button"
      data-active={active}
      {...props}
    >
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

export function ThemeTogglePlaceholder({
  icon: Glyph,
  ...props
}: React.ComponentProps<"div"> & {
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div data-slot="theme-toggle-placeholder" {...props}>
      <Glyph className="h-6 w-6" />
    </div>
  );
}
