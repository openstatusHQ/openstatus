"use client";

import { cn } from "@openstatus/ui/lib/utils";

import { useAppPageScroller } from "@/hooks/use-app-page-scroller";

/**
 * From md up, the card's scroller. Directly in the card or in `AppPage`; a
 * docked `AppPanel` takes `--app-panel-offset` off its right. A `div`: the
 * card around it (`SidebarInset`) is the page's `main`.
 */
export function AppPageMain({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  const ref = useAppPageScroller();
  return (
    <div
      {...props}
      ref={ref}
      data-slot="app-page-main"
      data-app-panel-moves
      tabIndex={-1}
      className={cn(
        "min-w-0 flex-1 outline-none md:min-h-0 md:[scrollbar-gutter:stable] md:overflow-y-auto md:overscroll-contain xl:mr-(--app-panel-offset)",
        className,
      )}
    >
      {children}
    </div>
  );
}
