import type { ThemeVars } from "@openstatus/theme-store";
import { SidebarProvider } from "@openstatus/ui/components/ui/sidebar";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

const SIDEBAR_WIDTH = "20rem";
const SIDEBAR_WIDTH_MOBILE = "18rem";

export function ThemeExplorerProvider(
  props: Omit<React.ComponentProps<typeof SidebarProvider>, "style">,
) {
  return (
    <SidebarProvider
      defaultOpen={true}
      style={
        {
          "--sidebar-width": SIDEBAR_WIDTH,
          "--sidebar-width-mobile": SIDEBAR_WIDTH_MOBILE,
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export function ThemeExplorerMain({
  className,
  ...props
}: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="theme-explorer-main"
      className={cn("mx-auto", className)}
      {...props}
    />
  );
}

export function ThemeExplorerFooter({
  className,
  ...props
}: React.ComponentProps<"footer">) {
  return (
    <footer
      data-slot="theme-explorer-footer"
      className={cn(
        "text-muted-foreground flex items-center justify-center gap-4 p-4 text-center font-mono text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function ThemeExplorerTitle({
  className,
  ...props
}: React.ComponentProps<"h1">) {
  return (
    <h1
      data-slot="theme-explorer-title"
      className={cn("text-2xl font-bold md:text-4xl", className)}
      {...props}
    />
  );
}

export function ThemeExplorerSubtitle({
  className,
  ...props
}: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="theme-explorer-subtitle"
      className={cn("text-muted-foreground font-medium md:text-lg", className)}
      {...props}
    />
  );
}

export function ThemePreview({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="theme-preview"
      className={cn(
        "border-border bg-background outline-background sticky top-0 z-10 overflow-hidden rounded-lg border outline-[3px] sm:relative",
        className,
      )}
      {...props}
    >
      <div className="relative">{children}</div>
    </div>
  );
}

export function ThemePreviewLabel({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="theme-preview-label"
      className={cn(
        "border-border bg-muted/50 absolute top-0 right-0 rounded-bl-lg border-b border-l px-2 py-0.5 text-[10px]",
        className,
      )}
      {...props}
    />
  );
}

export function ThemePreviewBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="theme-preview-body"
      className={cn("sm:p-8", className)}
      {...props}
    />
  );
}

const playgroundVariants = cva("h-full w-full", {
  variants: {
    size: {
      preview: "scale-80 sm:scale-100",
      // pointer-events-none: hover cards and tooltips portal to the body and lose the card's theme
      card: "pointer-events-none scale-80",
    },
  },
});

export function ThemePlayground({
  size,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  size: NonNullable<VariantProps<typeof playgroundVariants>["size"]>;
}) {
  return (
    <div
      data-slot="theme-playground"
      data-size={size}
      className={cn(playgroundVariants({ size }), className)}
      {...props}
    />
  );
}

export function ThemeCard({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li className={cn("group/theme-card space-y-1.5", className)} {...props} />
  );
}

export function ThemeCardPreview({
  active,
  onSelect,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "onSelect"> & {
  active?: boolean;
  onSelect: () => void;
}) {
  return (
    <div
      data-active={active}
      data-slot="theme-card"
      className={cn(
        "border-border focus:outline-ring/50 focus:ring-ring/50 data-[active=true]:border-ring data-[active=true]:outline-ring/50 relative h-40 cursor-pointer overflow-hidden rounded-md border transition-all outline-none focus:ring-2 data-[active=true]:outline-[3px]",
        className,
      )}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          onSelect();
        }
      }}
      {...props}
    />
  );
}

/** Scopes a theme's CSS variables to the card so it previews without touching the page. */
export function ThemeCardCanvas({
  vars,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "style"> & {
  vars?: ThemeVars;
}) {
  return (
    <div
      data-slot="theme-card-canvas"
      className={cn(
        "bg-background text-foreground absolute h-full w-full",
        className,
      )}
      style={vars as React.CSSProperties}
      inert
      {...props}
    />
  );
}

export function ThemeCardSkeleton() {
  return <Skeleton className="absolute h-full w-full" />;
}

export function ThemeCardMeta({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="theme-card-meta"
      className={cn("space-y-0.5 truncate", className)}
      {...props}
    />
  );
}

export function ThemeSwatch({ color }: { color?: string }) {
  return (
    <div
      data-slot="theme-swatch"
      className="bg-muted-foreground size-3.5 rounded-sm border"
      style={{ backgroundColor: color }}
    />
  );
}

export function ThemeSwatchSkeleton() {
  return <Skeleton className="size-3.5 rounded-sm" />;
}
