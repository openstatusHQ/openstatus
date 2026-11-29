import NextLink from "next/link";

import { cn } from "@/lib/utils";

/** A bordered tile to somewhere useful: one cell of a "where to next" grid. */
export function QuickLink({
  className,
  icon: Glyph,
  children,
  ...props
}: React.ComponentProps<typeof NextLink> & {
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <NextLink
      data-slot="quick-link"
      className={cn(
        "border-border bg-background font-commit-mono text-muted-foreground hover:bg-accent hover:text-accent-foreground flex items-center gap-2 rounded-md border px-4 py-2 text-sm transition-colors",
        className,
      )}
      {...props}
    >
      <Glyph className="h-4 w-4" />
      {children}
    </NextLink>
  );
}
