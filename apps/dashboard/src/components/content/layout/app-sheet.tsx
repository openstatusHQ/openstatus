import { SheetContent } from "@openstatus/ui/components/ui/sheet";
import { cn } from "@openstatus/ui/lib/utils";

// the slide covers the gap to the viewport too, or a sliver stays on screen
const SLIDE = {
  right: "calc(100% + var(--shell-inset))",
  left: "calc(-100% - var(--shell-inset))",
} as const;

/** A sheet that floats like the page's card: inset from the viewport, rounded, raised. */
export function AppSheetContent({
  className,
  side = "right",
  style,
  ...props
}: Omit<React.ComponentProps<typeof SheetContent>, "side"> & {
  side?: "left" | "right";
}) {
  return (
    <SheetContent
      side={side}
      className={cn(
        "inset-y-(--shell-inset) h-auto overflow-clip rounded-xl border-0 shadow-(--shell-sheet-shadow)",
        side === "right" ? "right-(--shell-inset)" : "left-(--shell-inset)",
        className,
      )}
      style={
        {
          "--tw-enter-translate-x": SLIDE[side],
          "--tw-exit-translate-x": SLIDE[side],
          ...style,
        } as React.CSSProperties
      }
      {...props}
    />
  );
}
