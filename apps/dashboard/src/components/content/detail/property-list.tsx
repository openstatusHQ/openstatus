"use client";

import { ArrowUpRight, ChevronDown, Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  DropdownMenuContent,
  DropdownMenuLabel,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { Input } from "@openstatus/ui/components/ui/input";
import { SelectItem, SelectTrigger } from "@openstatus/ui/components/ui/select";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { cn } from "@openstatus/ui/lib/utils";
import { useRef, useState } from "react";

import { Link } from "@/components/common/link/link";
import { DateTimePicker } from "@/components/common/picker/date-time-picker";
import { useComposedRefs } from "@/lib/composition";

export function PropertyList({
  children,
  className,
  ...props
}: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="property-list"
      className={cn("flex flex-col gap-1", className)}
      {...props}
    >
      {children}
    </dl>
  );
}

export function Property({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="property"
      className={cn(
        "grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-3 text-sm",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function PropertyLabel({
  children,
  className,
  mono,
  ...props
}: React.ComponentProps<"dt"> & {
  /** The label is itself a value, like a variable name. */
  mono?: boolean;
}) {
  return (
    <dt
      data-slot="property-label"
      className={cn(
        "text-muted-foreground truncate leading-8",
        mono && "font-mono",
        className,
      )}
      {...props}
    >
      {children}
    </dt>
  );
}

export function PropertyValue({
  children,
  className,
  tabular,
  wrap,
  ...props
}: React.ComponentProps<"dd"> & {
  tabular?: boolean;
  /** Lets `PropertyActions` drop under the control. */
  wrap?: boolean;
}) {
  return (
    <dd
      data-slot="property-value"
      className={cn(
        "flex min-h-8 min-w-0 items-center gap-2 font-mono",
        tabular && "tabular-nums",
        wrap && "flex-wrap",
        className,
      )}
      {...props}
    >
      {children}
    </dd>
  );
}

// pr-2 lines the arrow up with select chevrons on sibling rows.
export function PropertyLink({
  children,
  className,
  ...props
}: React.ComponentProps<typeof Link>) {
  return (
    <Link
      data-slot="property-link"
      className={cn(
        "group flex min-w-0 flex-1 items-center justify-between gap-2 pr-2 font-normal",
        className,
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
      <ArrowUpRight className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-colors" />
    </Link>
  );
}

// Borderless until hovered; -ml-2 against px-2 keeps the control's text on
// the value column's edge, so no border may add to the padding.
const propertyControlClassName =
  "hover:bg-accent dark:hover:bg-accent/50 -ml-2 h-8 w-[calc(100%+0.5rem)] min-w-0 border-0 bg-transparent px-2 shadow-none dark:bg-transparent";

export function PropertySelectTrigger({
  children,
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger
      size="sm"
      className={cn(
        propertyControlClassName,
        "data-[state=open]:bg-accent",
        className,
      )}
      {...props}
    >
      {children}
    </SelectTrigger>
  );
}

// Same chrome as PropertySelectTrigger, for rows that open a menu instead.
export function PropertyMenuTrigger({
  children,
  className,
  placeholder,
  ...props
}: React.ComponentProps<"button"> & {
  /** Muted: the row has no value yet. */
  placeholder?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="property-menu-trigger"
      className={cn(
        propertyControlClassName,
        "focus-visible:ring-ring/50 data-[state=open]:bg-accent flex items-center justify-between gap-2 rounded-md text-sm whitespace-nowrap transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        placeholder && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      <ChevronDown className="size-4 opacity-50" />
    </button>
  );
}

/**
 * Hovering shows the full value when the input clips it. The native date
 * picker icon is pinned right to line up with select chevrons.
 */
export function PropertyInput({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof Input>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const composedRef = useComposedRefs(ref, inputRef);
  const [clipped, setClipped] = useState<string | null>(null);
  return (
    <Tooltip
      open={clipped !== null}
      onOpenChange={(open) => {
        const input = inputRef.current;
        setClipped(
          open && input && input.scrollWidth > input.clientWidth
            ? input.value
            : null,
        );
      }}
    >
      <TooltipTrigger asChild>
        <Input
          ref={composedRef}
          className={cn(
            propertyControlClassName,
            "relative md:text-sm [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-2 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-50",
            className,
          )}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-xs break-words">
        {clipped}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A read-only value on one line. Hovering shows it in full, but only when the
 * row clips it: a value that fits gets no tooltip.
 */
export function PropertyText({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const ref = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  return (
    <Tooltip
      open={clipped}
      onOpenChange={(open) => {
        const el = ref.current;
        setClipped(open && !!el && el.scrollWidth > el.clientWidth);
      }}
    >
      <TooltipTrigger asChild>
        <span
          ref={ref}
          data-slot="property-text"
          className={cn("min-w-0 truncate", className)}
          {...props}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-xs font-mono break-words">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}

/** A value that copies itself on click. The tooltip confirms, or shows the text in full when the row clips it. */
export function PropertyCopy({
  className,
  children,
}: {
  className?: string;
  children: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [clipped, setClipped] = useState(false);
  const { copy, isCopied } = useCopyToClipboard();
  return (
    <Tooltip
      open={clipped || isCopied}
      onOpenChange={(open) => {
        const el = ref.current;
        setClipped(open && !!el && el.scrollWidth > el.clientWidth);
      }}
    >
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          data-slot="property-copy"
          onClick={() => copy(children, { withToast: false, timeout: 1000 })}
          className={cn(
            "focus-visible:ring-ring/50 block min-w-0 cursor-pointer truncate rounded-sm text-left outline-none focus-visible:ring-3",
            className,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="left"
        // a click on the value itself must not hide "Copied"
        onPointerDownOutside={(event) => event.preventDefault()}
        className="max-w-xs font-mono break-words"
      >
        {isCopied ? "Copied" : children}
      </TooltipContent>
    </Tooltip>
  );
}

/** As wide as its `PropertyMenuTrigger`. */
export function PropertyMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      align="start"
      className={cn("w-[var(--radix-dropdown-menu-trigger-width)]", className)}
      {...props}
    />
  );
}

/** A sentence at the top of a property menu; wraps instead of widening it. */
export function PropertyMenuNote({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuLabel>) {
  return (
    <DropdownMenuLabel
      className={cn(
        "text-muted-foreground font-normal whitespace-normal",
        className,
      )}
      {...props}
    />
  );
}

// The select popup is portaled, so it does not inherit the value column's mono.
// It is only as wide as its trigger: a long option truncates, not overflows.
// `locked`: the plan does not include it. Inert, with a lock where the check
// of the selected item sits; the two never meet, a locked item is not selected.
export function PropertySelectItem({
  className,
  locked,
  disabled,
  children,
  ...props
}: React.ComponentProps<typeof SelectItem> & { locked?: boolean }) {
  return (
    <SelectItem
      data-locked={locked || undefined}
      disabled={disabled || locked}
      className={cn("font-mono *:[span]:last:min-w-0", className)}
      {...props}
    >
      {children}
      {locked ? (
        <Lock
          role="img"
          aria-label="Not included in your plan"
          className="absolute right-2"
        />
      ) : null}
    </SelectItem>
  );
}

/** Save and reset under an edited control; needs `PropertyValue wrap`. */
export function PropertyActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="property-actions"
      className={cn("grid w-full grid-cols-2 gap-1 font-sans", className)}
      {...props}
    />
  );
}

export function PropertyButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return <Button size="sm" className={cn("h-7", className)} {...props} />;
}

export function PropertyError({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="property-error"
      className={cn("text-destructive col-span-full text-xs", className)}
      {...props}
    />
  );
}

/** Holds a control's height until it can render, so the row does not jump. */
export function PropertyPlaceholder({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="property-placeholder"
      className={cn("h-8", className)}
      {...props}
    />
  );
}

export function PropertySkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return <Skeleton className={cn("h-4 w-8", className)} {...props} />;
}

export function PropertyDateTimePicker({
  className,
  ...props
}: React.ComponentProps<typeof DateTimePicker>) {
  return (
    <DateTimePicker
      className={cn(
        propertyControlClassName,
        // the panel has no room for the calendar icon beside the date; the
        // hidden icon still matches the button's wider `has-[>svg]` padding
        "data-[state=open]:bg-accent dark:hover:bg-accent/50 has-[>svg]:px-2 md:text-sm [&>svg]:hidden",
        className,
      )}
      // below, like every other control in the panel
      side="bottom"
      {...props}
    />
  );
}
