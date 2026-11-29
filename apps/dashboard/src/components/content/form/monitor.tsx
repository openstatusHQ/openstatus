"use client";

import { Check, Copy } from "@openstatus/icons";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import { CommandList } from "@openstatus/ui/components/ui/command";
import { FormItem, FormLabel } from "@openstatus/ui/components/ui/form";
import { Label } from "@openstatus/ui/components/ui/label";
import { SelectTrigger } from "@openstatus/ui/components/ui/select";
import { Slider } from "@openstatus/ui/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

export function TickSliderRoot(props: React.ComponentProps<"div">) {
  return <div data-slot="tick-slider" {...props} />;
}

/** A slider over discrete steps; `invalid` paints the range destructive. */
export function TickSlider({
  className,
  invalid = false,
  ...props
}: React.ComponentProps<typeof Slider> & { invalid?: boolean }) {
  return (
    <Slider
      className={cn(
        invalid && "[&_[data-slot=slider-range]]:bg-destructive",
        className,
      )}
      {...props}
    />
  );
}

export function TickSliderScale({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="tick-slider-scale"
      aria-hidden="true"
      className={cn(
        "text-muted-foreground mt-3 flex w-full items-center justify-between gap-1 px-2.5 text-xs font-medium",
        className,
      )}
      {...props}
    />
  );
}

/** One labelled tick; zero-width so the label centres under its step. */
export function TickSliderMark({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="tick-slider-mark"
      className={cn(
        "flex w-0 flex-col items-center justify-center gap-2",
        className,
      )}
      {...props}
    >
      <span className="bg-muted-foreground/70 h-1 w-px" />
      {children}
    </span>
  );
}

/** The raw error a check returned, scrollable and whitespace-preserving. */
export function ErrorOutput({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="error-output"
      className={cn(
        "border-destructive/20 bg-destructive/10 max-h-48 overflow-auto rounded-md border p-2 whitespace-pre",
        className,
      )}
      {...props}
    >
      <p className="text-destructive font-mono text-sm">{children}</p>
    </div>
  );
}

/** A full-width button showing a value in monospace; click copies it. */
export function CopyValueButton({
  value,
  successMessage,
}: {
  value: string;
  successMessage: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();
  const Glyph = isCopied ? Check : Copy;

  return (
    <Button
      type="button"
      variant="outline"
      className="justify-between font-mono text-xs"
      onClick={() => copy(value, { successMessage })}
    >
      <span className="truncate">{value}</span>
      <Glyph size={16} className="text-muted-foreground" />
    </Button>
  );
}

/** A select trigger for a short unit next to a number input. */
export function SelectTriggerUnit({
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return <SelectTrigger className={cn("w-32", className)} {...props} />;
}

/** A select trigger in a dense row; its value truncates instead of widening the column. */
export function SelectTriggerCompact({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger className={cn("w-full min-w-16", className)} {...props}>
      <span className="truncate">{children}</span>
    </SelectTrigger>
  );
}

const itemPlacedVariants = cva("", {
  variants: { placement: { top: "self-start", hidden: "hidden" } },
});

/** A `FormItem` pinned to the top of its grid row, or kept in the form but not shown. */
export function FormItemPlaced({
  className,
  placement,
  ...props
}: React.ComponentProps<typeof FormItem> & {
  placement: NonNullable<VariantProps<typeof itemPlacedVariants>["placement"]>;
}) {
  return (
    <FormItem
      className={cn(itemPlacedVariants({ placement }), className)}
      {...props}
    />
  );
}

/** The up/down dot of a private location, with its last-seen time in a tooltip. */
export function LocationStatusDot({
  status,
  detail,
}: {
  status: "active" | "error";
  detail?: string | null;
}) {
  return (
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>
        {/* span, not button: a button inside the <label> is invalid HTML */}
        <span
          tabIndex={0}
          role="img"
          aria-label={detail ? `${status} · ${detail}` : status}
          className="focus-visible:ring-ring/50 relative inline-flex shrink-0 rounded-full outline-none focus-visible:ring-[3px]"
        >
          <span
            className={cn(
              "relative inline-flex size-2 rounded-full",
              status === "active" ? "bg-success" : "bg-destructive",
            )}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent className="font-sans">
        <span className="capitalize">{status}</span>
        {detail ? (
          <span className="text-primary-foreground/70"> · {detail}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

/** The selected tags inside a combobox trigger, overlapping until hovered. */
export function TagStack({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tag-stack"
      className={cn("group/badges flex flex-wrap -space-x-2", className)}
      {...props}
    />
  );
}

export function TagBadge({
  color,
  children,
}: {
  color: string;
  children: React.ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className="bg-background relative flex translate-x-0 items-center gap-1.5 rounded-full transition-transform hover:z-10 hover:translate-x-1"
    >
      <TagDot color={color} size="sm" />
      {children}
    </Badge>
  );
}

const tagDotVariants = cva("rounded-full", {
  variants: { size: { sm: "size-2.5", md: "mr-2 size-4" } },
});

/** A dot in the tag's own colour, which is user data and so not a token. */
export function TagDot({
  color,
  size,
}: {
  color: string;
  size: NonNullable<VariantProps<typeof tagDotVariants>["size"]>;
}) {
  return (
    <div
      data-slot="tag-dot"
      data-size={size}
      className={tagDotVariants({ size })}
      style={{ backgroundColor: color }}
    />
  );
}

export function TagCommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandList>) {
  return <CommandList className={cn("w-full", className)} {...props} />;
}

/** The label of a control that is shown here but can only be changed elsewhere. */
export function ReadOnlyLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return <Label className={cn("opacity-50", className)} {...props} />;
}

/** A small secondary badge naming a provider next to its glyph. */
export function ProviderBadge({
  icon: Glyph,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <Badge variant="secondary" className="px-1.5 py-px font-mono text-[10px]">
      <Glyph className="size-2.5" />
      {children}
    </Badge>
  );
}

/** The heading label of a list of options. */
export function FormLabelLarge({
  className,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return <FormLabel className={cn("text-base", className)} {...props} />;
}

/** A forced line break between two sentences of one description. */
export function LineBreak() {
  return <br />;
}
