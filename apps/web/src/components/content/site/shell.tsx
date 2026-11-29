import { cn } from "../../../lib/utils";

export function SiteShell({
  className,
  variant = "content",
  ...props
}: React.ComponentProps<"div"> & { variant?: "content" | "docs" }) {
  return (
    <div
      data-slot="site-shell"
      data-font={variant === "content" ? "mono" : undefined}
      className={cn(
        "mx-auto flex min-h-screen flex-col gap-4",
        variant === "content" ? "max-w-5xl font-mono" : "max-w-7xl font-sans",
        className,
      )}
      {...props}
    />
  );
}

export function SiteMain({
  className,
  ...props
}: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="site-main"
      className={cn("flex-1 px-3 py-3", className)}
      {...props}
    />
  );
}
