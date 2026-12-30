import { Lock } from "@openstatus/icons";
import {
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@openstatus/ui/components/ui/card";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { Card } from "@/components/common/card/card";

export function ActionCard({
  children,
  className,
  fill,
  dashed,
  ...props
}: React.ComponentProps<"div"> & {
  /** Take the whole grid cell, so cards in a row share a height. */
  fill?: boolean;
  dashed?: boolean;
}) {
  return (
    <Card
      className={cn(
        "group/action-card gap-4 py-4",
        fill && "h-full w-full",
        dashed && "border-dashed",
        className,
      )}
      {...props}
    >
      {children}
    </Card>
  );
}

export function ActionCardHeader({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <CardHeader className={cn("px-4 [.border-b]:pb-4", className)} {...props}>
      {children}
    </CardHeader>
  );
}

const groupVariants = cva("grid gap-4", {
  variants: {
    cols: {
      "3": "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
      // for `ActionOption`: a name each, so more of them fit a row
      "4": "grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4",
    },
  },
});

export function ActionCardGroup({
  children,
  className,
  cols,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof groupVariants>) {
  return (
    <div
      data-slot="action-card-group"
      className={cn(groupVariants({ cols }), className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * One choice among many of the same kind, as a row: its glyph, its name, and
 * a lock when the plan leaves it out. A real control (a button, or a link with
 * `href`), so the keyboard reaches it; a card is for a choice that needs a
 * sentence to explain it.
 */
export function ActionOption({
  icon: Glyph,
  locked,
  href,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  icon: React.ComponentType<{ className?: string }>;
  locked?: boolean;
  href?: string;
}) {
  const classes = cn(
    "border-border hover:bg-accent focus-visible:ring-ring/50 flex h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-left text-sm font-medium transition-colors duration-150 ease-out outline-none focus-visible:ring-3 pointer-coarse:h-11",
    className,
  );
  const content = (
    <>
      <Glyph aria-hidden className="text-muted-foreground size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {locked ? <ActionCardLock /> : null}
    </>
  );
  if (href) {
    return (
      <a data-slot="action-option" href={href} className={classes}>
        {content}
      </a>
    );
  }
  return (
    <button
      data-slot="action-option"
      type="button"
      className={classes}
      {...props}
    >
      {content}
    </button>
  );
}

/** A card that opens something instead of navigating. */
export function ActionCardButton({
  className,
  type = "button",
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      data-slot="action-card-button"
      type={type}
      className={cn("cursor-pointer text-left", className)}
      {...props}
    />
  );
}

/** The bordered tile left of an `ActionCardTitle`; empty for a placeholder card. */
export function ActionCardIcon({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="action-card-icon"
      className={cn(
        "border-border bg-muted flex size-6 items-center justify-center rounded-md border",
        className,
      )}
      {...props}
    />
  );
}

/** Closes the title line of an option the plan does not include. */
export function ActionCardLock({
  className,
  ...props
}: React.ComponentProps<typeof Lock>) {
  return (
    <Lock
      role="img"
      aria-label="Not included in your plan"
      className={cn(
        "text-muted-foreground ml-auto size-3.5 shrink-0",
        className,
      )}
      {...props}
    />
  );
}

export function ActionCardTitle({
  children,
  ...props
}: React.ComponentProps<"div">) {
  return <CardTitle {...props}>{children}</CardTitle>;
}

export function ActionCardDescription({
  children,
  ...props
}: React.ComponentProps<"div">) {
  return <CardDescription {...props}>{children}</CardDescription>;
}

export function ActionCardContent({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <CardContent className={cn("px-4", className)} {...props}>
      {children}
    </CardContent>
  );
}

export function ActionCardFooter({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <CardFooter className={cn("px-4 [.border-t]:pt-4", className)} {...props}>
      {children}
    </CardFooter>
  );
}
