import type { IconType } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

/** Quiet header button that lifts with its key hint on hover and while open. */
export function FeedbackTrigger({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "group text-muted-foreground hover:text-foreground data-[state=open]:text-foreground h-7 gap-0 px-2 text-sm hover:bg-transparent pointer-coarse:h-11",
        className,
      )}
      {...props}
    />
  );
}

/** A key hint inside a feedback button; follows the button's hover and open state. */
export function FeedbackKbd({
  className,
  ...props
}: React.ComponentProps<typeof Kbd>) {
  return (
    <Kbd
      className={cn(
        "group-hover:text-foreground group-data-[state=open]:text-foreground ml-1 font-mono",
        className,
      )}
      {...props}
    />
  );
}

/** Chromeless popover: the textarea or the success panel is the surface. */
export function FeedbackContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      className={cn("relative border-none p-0", className)}
      {...props}
    />
  );
}

/** Same footprint as the textarea, so the popover does not jump on submit. */
export function FeedbackSuccess({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="feedback-success"
      className={cn(
        "border-input flex h-[110px] flex-col items-center justify-center gap-1 rounded-md border p-3 text-base shadow-xs",
        className,
      )}
      {...props}
    />
  );
}

export function FeedbackTextarea({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      className={cn("field-sizing-fixed h-[110px] resize-none p-3", className)}
      {...props}
    />
  );
}

const actionVariants = cva("group absolute gap-0", {
  variants: {
    corner: { left: "bottom-1.5 left-1.5", right: "right-1.5 bottom-1.5" },
  },
});

/** A ghost button pinned to a bottom corner of the textarea. */
export function FeedbackAction({
  className,
  corner,
  ...props
}: React.ComponentProps<typeof Button> & {
  corner: NonNullable<VariantProps<typeof actionVariants>["corner"]>;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className={cn(actionVariants({ corner }), className)}
      {...props}
    />
  );
}

const actionIconVariants = cva("size-4", {
  variants: { motion: { pulse: "animate-pulse", spin: "animate-spin" } },
});

export function FeedbackActionIcon({
  icon: Glyph,
  motion,
}: VariantProps<typeof actionIconVariants> & { icon: IconType }) {
  return <Glyph aria-hidden className={actionIconVariants({ motion })} />;
}
