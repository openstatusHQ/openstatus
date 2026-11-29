import { Button } from "@openstatus/ui/components/ui/button";

import { IconCloudProvider } from "@/components/common/icon-cloud-provider";
import { cn } from "@/lib/utils";

import type { ToolTone } from "./status";

const TEXT_TONE = {
  muted: "text-muted-foreground",
  faint: "text-muted-foreground/30",
  success: "text-success",
  "success-soft": "text-success/80",
  info: "text-info",
  warning: "text-warning",
  destructive: "text-destructive",
} as const satisfies Record<ToolTone, string>;

const WRAP = {
  nowrap: "whitespace-nowrap",
  break: "break-words",
} as const;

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
}: React.ComponentProps<"tr"> & {
  /** Highlights on hover, for a row that opens a dialog. */
  interactive?: boolean;
  pointer?: boolean;
}) {
  return (
    <tr
      data-slot="tool-table-row"
      className={
        cn(
          interactive && "hover:bg-muted/50",
          pointer && "cursor-pointer",
          className,
        ) || undefined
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
}: React.ComponentProps<"th"> & {
  /** `icon` is the fixed column that holds a provider icon or status square. */
  width?: "icon";
  align?: "right";
  wrap?: keyof typeof WRAP;
  /** No padding, for a header that is a sort button. */
  flush?: boolean;
}) {
  return (
    <th
      data-slot="tool-table-head"
      className={
        cn(
          width === "icon" && "w-12",
          flush && "p-0!",
          align === "right" && "text-right!",
          wrap && WRAP[wrap],
          className,
        ) || undefined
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
}: React.ComponentProps<"td"> & {
  /** `empty` is the dashed "no data" cell that spans the table. */
  variant?: "empty";
  align?: "right";
  wrap?: keyof typeof WRAP;
  tone?: ToolTone;
  weight?: "medium";
  tabular?: boolean;
  /** Caps the width so a long value wraps instead of stretching the table. */
  constrained?: boolean;
  /** Keeps the row height of a placeholder row. */
  blank?: boolean;
}) {
  return (
    <td
      data-slot="tool-table-cell"
      className={
        cn(
          variant === "empty" &&
            "border-border border border-dashed text-center",
          align === "right" && "text-right!",
          tabular && "tabular-nums",
          weight === "medium" && "font-medium",
          constrained && "max-w-md",
          wrap && WRAP[wrap],
          tone && TEXT_TONE[tone],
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

const PROVIDER_PLACEMENT = {
  cell: "mx-auto size-4",
  inline: "inline size-4",
} as const;

/** The cloud provider glyph of a region: centred in its column, or inline after text. */
export function ToolProviderIcon({
  provider,
  placement = "cell",
  muted,
}: {
  provider: string;
  placement?: keyof typeof PROVIDER_PLACEMENT;
  muted?: boolean;
}) {
  return (
    <IconCloudProvider
      provider={provider}
      className={cn(
        muted && "text-muted-foreground",
        PROVIDER_PLACEMENT[placement],
      )}
    />
  );
}
