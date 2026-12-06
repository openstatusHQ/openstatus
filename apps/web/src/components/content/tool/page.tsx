import { type VariantProps, cva } from "class-variance-authority";

import { Prose } from "@/components/content/prose";
import { cn } from "@/lib/utils";

import type { ToolTone } from "./status";

// `space-y` on purpose in this file: the children carry prose margins, which
// collapse with it. A flex `gap` would add to them instead.

export function ToolPage({
  stacked,
  ...props
}: Omit<React.ComponentProps<typeof Prose>, "className" | "as"> & {
  /** Spaces children that have no prose margin of their own. */
  stacked?: boolean;
}) {
  return <Prose className={cn(stacked && "space-y-4")} {...props} />;
}

export function ToolPageLead(props: React.ComponentProps<"p">) {
  return <p data-slot="tool-page-lead" className="text-lg" {...props} />;
}

/** Small muted copy under or beside a control. `flush` drops the prose margin. */
export function ToolNote({
  flush,
  relaxed,
  ...props
}: React.ComponentProps<"p"> & { flush?: boolean; relaxed?: boolean }) {
  return (
    <p
      data-slot="tool-note"
      className={cn(
        "text-muted-foreground text-sm",
        flush && "my-0!",
        relaxed && "leading-6",
      )}
      {...props}
    />
  );
}

/** The blocks of a stored report, one under the other. */
export function ToolSections(props: React.ComponentProps<"div">) {
  return <div data-slot="tool-sections" className="space-y-4" {...props} />;
}

/** An interactive tool that opts out of the article's prose styles. */
export function ToolIsland(props: React.ComponentProps<"div">) {
  return (
    <div data-slot="tool-island" className="not-prose space-y-8" {...props} />
  );
}

export function ToolList({
  muted,
  ...props
}: React.ComponentProps<"ul"> & { muted?: boolean }) {
  return (
    <ul
      data-slot="tool-list"
      className={cn(muted && "text-muted-foreground text-sm") || undefined}
      {...props}
    />
  );
}

export function ToolCallout(props: React.ComponentProps<"blockquote">) {
  return <blockquote data-slot="tool-callout" {...props} />;
}

export function ToolDisclosure(props: React.ComponentProps<"details">) {
  return <details data-slot="tool-disclosure" {...props} />;
}

export function ToolDisclosureSummary(props: React.ComponentProps<"summary">) {
  return <summary data-slot="tool-disclosure-summary" {...props} />;
}

/** The "monitor this" prompt under a result: copy on the left, one action on the right. */
export function ToolCta({
  spaced,
  ...props
}: React.ComponentProps<"div"> & { spaced?: boolean }) {
  return (
    <div
      data-slot="tool-cta"
      className={cn(
        "border-border bg-muted/30 grid gap-4 border p-3 sm:grid-cols-3",
        spaced && "mt-4",
      )}
      {...props}
    />
  );
}

export function ToolCtaBody(props: React.ComponentProps<"div">) {
  return <div data-slot="tool-cta-body" className="sm:col-span-2" {...props} />;
}

export function ToolCtaTitle(props: React.ComponentProps<"p">) {
  return (
    <p data-slot="tool-cta-title" className="my-0! font-semibold" {...props} />
  );
}

export function ToolCtaAction(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-cta-action"
      className="flex items-center sm:col-span-1 sm:justify-end"
      {...props}
    />
  );
}

/** A bordered row of up to three headline figures. */
export function ToolStats(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-stats"
      className="border-border grid gap-4 border p-3 sm:grid-cols-3"
      {...props}
    />
  );
}

export function ToolStat(props: React.ComponentProps<"div">) {
  return <div data-slot="tool-stat" className="sm:col-span-1" {...props} />;
}

const statValueVariants = cva("my-0! text-3xl font-semibold", {
  variants: {
    tone: {
      muted: "text-muted-foreground",
      success: "text-success",
      warning: "text-warning",
      destructive: "text-destructive",
    } satisfies Partial<Record<ToolTone, string>>,
    tabular: { true: "tabular-nums" },
  },
});

export function ToolStatValue({
  tone,
  tabular,
  ...props
}: React.ComponentProps<"p"> & VariantProps<typeof statValueVariants>) {
  return (
    <p
      data-slot="tool-stat-value"
      className={statValueVariants({ tone, tabular })}
      {...props}
    />
  );
}

const severityPanelVariants = cva("space-y-3 border-2 p-3", {
  variants: {
    level: {
      SEV0: "border-red-500",
      SEV1: "border-orange-500",
      SEV2: "border-yellow-500",
      SEV3: "border-green-500",
    },
  },
});

/** The classified severity, framed in its level's colour. */
export function ToolSeverityPanel({
  level,
  ...props
}: React.ComponentProps<"div"> & {
  level: NonNullable<VariantProps<typeof severityPanelVariants>["level"]>;
}) {
  return (
    <div
      data-slot="tool-severity-panel"
      data-level={level}
      className={severityPanelVariants({ level })}
      {...props}
    />
  );
}

export function ToolSeverityTitle(props: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="tool-severity-title"
      className="mt-0! font-mono text-2xl font-medium"
      {...props}
    />
  );
}

export function ToolFacts(props: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="tool-facts"
      className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3"
      {...props}
    />
  );
}

export function ToolFact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="tool-fact">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground font-medium">{children}</dd>
    </div>
  );
}
