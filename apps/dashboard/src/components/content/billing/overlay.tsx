import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

export function BillingOverlayContainer({
  children,
  className,
  fill,
  ...props
}: React.ComponentProps<"div"> & {
  /** Take the rest of a flex column and lay the content out as one. */
  fill?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative",
        fill && "flex min-h-0 flex-1 flex-col",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** The locked example under the overlay: seen, but out of reach of pointer, Tab and screen readers. */
export function BillingOverlayContent({
  children,
  className,
  fill,
  ...props
}: React.ComponentProps<"div"> & {
  /** With the container's `fill`: pass its height on to the content. */
  fill?: boolean;
}) {
  return (
    <div
      inert
      aria-hidden
      className={cn(fill && "flex min-h-0 flex-1 flex-col", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function BillingOverlay({
  children,
  className,
  fade = "half",
  ...props
}: React.ComponentProps<"div"> & {
  /** Where the gradient turns solid: `late` keeps more of a short list visible. */
  fade?: "half" | "late";
}) {
  return (
    <div
      className={cn(
        "to-background absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-transparent p-2",
        fade === "late" ? "to-70%" : "to-50%",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function BillingOverlayButton({
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button size="sm" {...props}>
      {children}
    </Button>
  );
}

export function BillingOverlayDescription({
  children,
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      className={cn(
        "text-muted-foreground max-w-xs text-center text-sm",
        className,
      )}
      {...props}
    >
      {children}
    </p>
  );
}
