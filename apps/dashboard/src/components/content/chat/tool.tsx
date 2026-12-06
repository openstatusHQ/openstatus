import { Api, ChevronDown, Table } from "@openstatus/icons";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import type { StatusVariant } from "@/components/common/status/dot";

export function ChatToolCard({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-card"
      className={cn(
        "not-prose bg-background w-full overflow-hidden rounded-xl border outline-none",
        className,
      )}
      {...props}
    />
  );
}

export function ChatToolCardHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-card-header"
      className={cn("flex items-center gap-2 p-3 text-sm", className)}
      {...props}
    />
  );
}

export function ChatToolCardBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-card-body"
      className={cn("border-t p-3", className)}
      {...props}
    />
  );
}

export function ChatToolCardFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-card-footer"
      className={cn(
        "bg-muted/30 flex items-center justify-end gap-2 border-t p-3",
        className,
      )}
      {...props}
    />
  );
}

export function ChatToolSummarySkeleton() {
  return <Skeleton className="h-4 w-48" />;
}

export function ChatToolKbd({
  className,
  onPrimary,
  ...props
}: React.ComponentProps<typeof Kbd> & {
  /** Inside a primary button, where the stock muted fill disappears. */
  onPrimary?: boolean;
}) {
  return (
    <Kbd
      className={cn(
        onPrimary && "bg-primary-foreground/20 text-primary-foreground",
        "font-mono",
        className,
      )}
      {...props}
    />
  );
}

export function ChatToolJson({
  className,
  capped,
  ...props
}: React.ComponentProps<"pre"> & {
  /** Scrolls inside a fixed height instead of growing the card. */
  capped?: boolean;
}) {
  return (
    <pre
      data-slot="chat-tool-json"
      className={cn(
        "bg-muted/50 p-2 text-xs",
        capped
          ? "max-h-64 overflow-auto rounded"
          : "overflow-x-auto rounded-md",
        className,
      )}
      {...props}
    />
  );
}

export function ChatToolPanel({
  label,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { label: string }) {
  return (
    <div
      data-slot="chat-tool-panel"
      className={cn("flex flex-col gap-1", className)}
      {...props}
    >
      <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {label}
      </h4>
      <ChatToolJson>{children}</ChatToolJson>
    </div>
  );
}

const noteVariants = cva("rounded-md p-2 text-xs", {
  variants: {
    tone: {
      destructive: "bg-destructive/10 text-destructive",
      muted: "bg-muted/50 text-muted-foreground",
    },
  },
});

export function ChatToolNote({
  className,
  tone,
  ...props
}: React.ComponentProps<"div"> & {
  tone: NonNullable<VariantProps<typeof noteVariants>["tone"]>;
}) {
  return (
    <div
      data-slot="chat-tool-note"
      className={cn(noteVariants({ tone }), className)}
      {...props}
    />
  );
}

const dotVariants = cva("inline-flex rounded-full", {
  variants: {
    variant: {
      default: "bg-muted-foreground",
      success: "bg-success",
      warning: "bg-warning",
      destructive: "bg-destructive",
      info: "bg-info",
    } satisfies Record<StatusVariant, string>,
    ping: {
      true: "absolute size-full animate-ping opacity-75",
      false: "relative size-2",
    },
  },
  defaultVariants: { variant: "default", ping: false },
});

export function ChatToolStateDot({
  variant,
  pulse,
}: {
  variant?: StatusVariant;
  /** A call in flight. */
  pulse?: boolean;
}) {
  return (
    <span
      data-slot="chat-tool-state-dot"
      data-variant={variant ?? "default"}
      className="relative inline-flex size-2 shrink-0"
    >
      {pulse ? <span className={dotVariants({ variant, ping: true })} /> : null}
      <span className={dotVariants({ variant })} />
    </span>
  );
}

export function ChatToolDisclosure({
  className,
  ...props
}: React.ComponentProps<typeof Collapsible>) {
  return (
    <Collapsible
      className={cn("not-prose group w-full rounded-xl border", className)}
      {...props}
    />
  );
}

export function ChatToolDisclosureTrigger({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <CollapsibleTrigger asChild>
      <div
        role="button"
        tabIndex={0}
        data-slot="chat-tool-disclosure-trigger"
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 rounded-xl p-3 text-left text-sm",
          className,
        )}
        {...props}
      />
    </CollapsibleTrigger>
  );
}

export type ChatToolView = "rich" | "raw";

/** Rich/raw switch in a disclosure header; hidden but still laid out while closed. */
export function ChatToolViewToggle({
  view,
  onViewChange,
  open,
}: {
  view: ChatToolView;
  onViewChange: (view: ChatToolView) => void;
  open: boolean;
}) {
  return (
    <div
      data-slot="chat-tool-view-toggle"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(!open && "invisible")}
      aria-hidden={!open}
    >
      <Tabs
        value={view}
        // safe because the only triggers below are "rich" and "raw"
        onValueChange={(v) => onViewChange(v as ChatToolView)}
      >
        <TabsList className="h-6 p-[2px]">
          <TabsTrigger
            value="rich"
            aria-label="Rich view"
            tabIndex={open ? 0 : -1}
            className="h-[18px] px-1 [&_svg:not([class*='size-'])]:size-3"
          >
            <Table />
          </TabsTrigger>
          <TabsTrigger
            value="raw"
            aria-label="Raw view"
            tabIndex={open ? 0 : -1}
            className="h-[18px] px-1 [&_svg:not([class*='size-'])]:size-3"
          >
            <Api />
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}

export function ChatToolChevron({ open }: { open: boolean }) {
  return (
    <ChevronDown
      className={cn(
        "text-muted-foreground size-4 shrink-0 transition-transform",
        open && "rotate-180",
      )}
    />
  );
}

export function ChatToolDisclosureContent({
  animate,
  children,
  className,
  ...props
}: React.ComponentProps<typeof CollapsibleContent> & {
  /** Off for the first paint, so a tool that mounts open does not play the open animation. */
  animate: boolean;
}) {
  return (
    <CollapsibleContent
      data-animate={animate}
      className={cn(
        "overflow-hidden",
        "data-[animate=true]:data-[state=closed]:animate-collapsible-up data-[animate=true]:data-[state=open]:animate-collapsible-down",
        className,
      )}
      {...props}
    >
      <div className="flex flex-col gap-3 p-3 pt-0">{children}</div>
    </CollapsibleContent>
  );
}
