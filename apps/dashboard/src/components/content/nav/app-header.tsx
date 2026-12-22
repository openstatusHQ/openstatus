import { AppPanelTrigger } from "@/components/content/layout/app-panel";
import { cn } from "@/lib/utils";

/** The hairline is drawn inside, so controls centre on the full 48px. */
export function AppHeader({
  children,
  className,
  navOnly,
  ...props
}: React.ComponentProps<"header"> & {
  /** Holds nothing but the nav toggle, which phones need and md up has in the nav. */
  navOnly?: boolean;
}) {
  return (
    <header
      data-slot="app-header"
      className={cn(
        "bg-background h-app-header hairline-b flex shrink-0 items-center gap-2 pr-2 pl-2 max-md:sticky max-md:top-0 max-md:z-10 md:pr-2.5 md:pl-4",
        navOnly && "md:hidden",
        className,
      )}
      {...props}
    >
      {children}
    </header>
  );
}

export function AppHeaderContent({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-header-content"
      className={cn("flex min-w-0 flex-1 items-center gap-2", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/** The header's right end; the right panel's toggle is always its last item. */
export function AppHeaderActions({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-header-actions"
      className={cn("ml-auto flex shrink-0 items-center gap-2", className)}
      {...props}
    >
      {children}
      <AppPanelTrigger />
    </div>
  );
}
