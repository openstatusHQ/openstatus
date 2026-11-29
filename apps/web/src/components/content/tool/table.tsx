import { Button } from "@openstatus/ui/components/ui/button";
import { type VariantProps, cva } from "class-variance-authority";

import { IconCloudProvider } from "@/components/common/icon-cloud-provider";
import { cn } from "@/lib/utils";

import type { ToolTone } from "./status";

const WRAP = {
  nowrap: "whitespace-nowrap",
  break: "break-words",
} as const;

const ALIGN = { right: "text-right!" } as const;

const rowVariants = cva("", {
  variants: {
    /** Highlights on hover, for a row that opens a dialog. */
    interactive: { true: "hover:bg-muted/50" },
    pointer: { true: "cursor-pointer" },
  },
});

const headVariants = cva("", {
  variants: {
    /** `icon` is the fixed column that holds a provider icon or status square. */
    width: { icon: "w-12" },
    align: ALIGN,
    wrap: WRAP,
    /** No padding, for a header that is a sort button. */
    flush: { true: "p-0!" },
  },
});

const cellVariants = cva("", {
  variants: {
    /** `empty` is the dashed "no data" cell that spans the table. */
    variant: { empty: "border-border border border-dashed text-center" },
    align: ALIGN,
    wrap: WRAP,
    tone: {
      muted: "text-muted-foreground",
      faint: "text-muted-foreground/30",
      success: "text-success",
      "success-soft": "text-success/80",
      info: "text-info",
      warning: "text-warning",
      destructive: "text-destructive",
    } satisfies Record<ToolTone, string>,
    weight: { medium: "font-medium" },
    tabular: { true: "tabular-nums" },
    /** Caps the width so a long value wraps instead of stretching the table. */
    constrained: { true: "max-w-md" },
  },
});

const providerIconVariants = cva("size-4", {
  variants: {
    placement: { cell: "mx-auto", inline: "inline" },
    muted: { true: "text-muted-foreground" },
  },
  defaultVariants: { placement: "cell" },
});

/**
 * `scroll` is the page table in its own scroller, `bare` a key/value table in a
 * dialog, `inset` a table that sits flush inside a tab panel.
 */
export function ToolTable({
  variant = "scroll",
  className,
  ...props
}: React.ComponentProps<"table"> & { variant?: "scroll" | "bare" | "inset" }) {
  if (variant === "bare") {
    return <table data-slot="tool-table" className={className} {...props} />;
  }
  if (variant === "inset") {
    return (
      <div className="min-w-0">
        <table
          data-slot="tool-table"
          className={cn("my-0!", className)}
          {...props}
        />
      </div>
    );
  }
  return (
    <div className="table-wrapper">
      <table data-slot="tool-table" className={className} {...props} />
    </div>
  );
}

export function ToolTableHeader(props: React.ComponentProps<"thead">) {
  return <thead data-slot="tool-table-header" {...props} />;
}

export function ToolTableBody(props: React.ComponentProps<"tbody">) {
  return <tbody data-slot="tool-table-body" {...props} />;
}

export function ToolTableCaption(props: React.ComponentProps<"caption">) {
  return <caption data-slot="tool-table-caption" {...props} />;
}

export function ToolTableRow({
  interactive,
  pointer,
  className,
  ...props
}: React.ComponentProps<"tr"> & VariantProps<typeof rowVariants>) {
  return (
    <tr
      data-slot="tool-table-row"
      className={
        cn(rowVariants({ interactive, pointer }), className) || undefined
      }
      {...props}
    />
  );
}

export function ToolTableHead({
  width,
  align,
  wrap,
  flush,
  className,
  ...props
}: Omit<React.ComponentProps<"th">, "align" | "width"> &
  VariantProps<typeof headVariants>) {
  return (
    <th
      data-slot="tool-table-head"
      className={
        cn(headVariants({ width, align, wrap, flush }), className) || undefined
      }
      {...props}
    />
  );
}

export function ToolTableCell({
  variant,
  align,
  wrap,
  tone,
  weight,
  tabular,
  constrained,
  blank,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"td">, "align"> &
  VariantProps<typeof cellVariants> & {
    /** Keeps the row height of a placeholder row. */
    blank?: boolean;
  }) {
  return (
    <td
      data-slot="tool-table-cell"
      className={
        cn(
          cellVariants({
            variant,
            align,
            wrap,
            tone,
            weight,
            tabular,
            constrained,
          }),
          className,
        ) || undefined
      }
      {...props}
    >
      {blank ? <br /> : children}
    </td>
  );
}

const ARROW = "shrink-0 text-[9px]";

export function ToolTableSort({
  children,
  direction,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "className"> & {
  direction?: "asc" | "desc";
}) {
  return (
    <Button
      variant="ghost"
      className="h-auto! w-full rounded-none px-3 py-2 text-base md:text-base"
      {...props}
    >
      {children}
      <span className="ml-2 flex flex-col">
        <span
          aria-hidden="true"
          className={cn(
            ARROW,
            direction === "asc"
              ? "text-accent-foreground"
              : "text-muted-foreground",
          )}
        >
          ▲
        </span>
        <span
          aria-hidden="true"
          className={cn(
            ARROW,
            direction === "desc"
              ? "text-accent-foreground"
              : "text-muted-foreground",
          )}
        >
          ▼
        </span>
      </span>
    </Button>
  );
}

/** The cloud provider glyph of a region: centred in its column, or inline after text. */
export function ToolProviderIcon({
  provider,
  placement,
  muted,
}: VariantProps<typeof providerIconVariants> & { provider: string }) {
  return (
    <IconCloudProvider
      provider={provider}
      className={providerIconVariants({ placement, muted })}
    />
  );
}
