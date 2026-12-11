import { Button } from "@openstatus/ui/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
} from "@openstatus/ui/components/ui/input-group";
import { cn } from "@openstatus/ui/lib/utils";
import Link from "next/link";
import type React from "react";

import { statusHref } from "@/app/(landing)/status/status-href";
import { STATUS_LETTERS } from "@/app/(landing)/status/status-index";
import {
  ContentBoxContainer,
  ContentBoxDescription,
  ContentBoxTitle,
} from "@/components/content/listing/box";
import { CustomLink } from "@/content/mdx-components/custom-link";

import { AgentPromptCopy } from "./agent-prompt-copy";
import { ServiceStatusLabel } from "./external-service-pill";

export type ServiceItem = {
  slug: string;
  name: string;
  indicator: string;
  status: string;
  statusMessage: string;
  escalated: boolean;
};

// Cells draw their own right/bottom edge, so a short last row leaves blank
// space instead of a filled block.
const TILE_GRID =
  "border-border grid border-t border-l [&>*]:border-border [&>*]:border-r [&>*]:border-b";
const TILE_LINK =
  "hover:bg-muted! no-underline! transition-colors duration-150 motion-reduce:transition-none";

export function StatusSection({
  id,
  title,
  count,
  aside,
  children,
}: {
  id: string;
  title: string;
  count?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="not-prose flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2
          id={id}
          className="text-foreground m-0! border-t-0! pt-0! text-base font-semibold"
        >
          {title}
          {count ? (
            <span className="text-muted-foreground ml-2 font-normal tabular-nums">
              {count}
            </span>
          ) : null}
        </h2>
        {aside ? (
          <span className="text-muted-foreground text-sm">{aside}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function IssueList({ services }: { services: ServiceItem[] }) {
  return (
    <div className={cn(TILE_GRID, "grid-cols-1")}>
      {services.map((s) => (
        <Link
          prefetch={false}
          key={s.slug}
          href={`/status/${s.slug}`}
          className={cn(
            TILE_LINK,
            "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-3 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]",
          )}
        >
          <span className="text-foreground truncate font-medium">{s.name}</span>
          <span className="text-muted-foreground order-last col-span-2 truncate text-sm sm:order-none sm:col-span-1">
            {s.statusMessage}
          </span>
          <ServiceStatusLabel
            indicator={s.indicator}
            status={s.status}
            escalated={s.escalated}
            align="right"
          />
        </Link>
      ))}
    </div>
  );
}

export function PopularGrid({
  services,
}: {
  services: (Pick<
    ServiceItem,
    "slug" | "name" | "indicator" | "status" | "escalated"
  > & { href?: string })[];
}) {
  return (
    <div className={cn(TILE_GRID, "grid-cols-2 sm:grid-cols-4")}>
      {services.map((s) => (
        <Link
          prefetch={false}
          key={s.href ?? s.slug}
          href={s.href ?? `/status/${s.slug}`}
          className={cn(TILE_LINK, "flex flex-col gap-1 p-3")}
        >
          <span className="text-foreground truncate font-medium">{s.name}</span>
          <ServiceStatusLabel
            indicator={s.indicator}
            status={s.status}
            escalated={s.escalated}
          />
        </Link>
      ))}
    </div>
  );
}

export function ServiceList({
  services,
}: {
  services: (Pick<ServiceItem, "slug" | "name" | "indicator" | "status"> & {
    escalated?: boolean;
    href?: string;
  })[];
}) {
  return (
    <div className={cn(TILE_GRID, "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3")}>
      {services.map((s) => (
        <Link
          prefetch={false}
          key={s.href ?? s.slug}
          href={s.href ?? `/status/${s.slug}`}
          className={cn(
            TILE_LINK,
            "flex items-center justify-between gap-3 px-3 py-2",
          )}
        >
          <span className="text-foreground truncate">{s.name}</span>
          <ServiceStatusLabel
            indicator={s.indicator}
            status={s.status}
            escalated={s.escalated}
            quietWhenOk
            align="right"
          />
        </Link>
      ))}
    </div>
  );
}

export function LetterNav({ active }: { active: string | null }) {
  const items = [
    { key: null, label: "All" },
    ...STATUS_LETTERS.map((l) => ({
      key: l,
      label: l === "0" ? "#" : l.toUpperCase(),
    })),
  ];
  return (
    <nav
      aria-label="Browse by letter"
      className={cn(
        TILE_GRID,
        "grid-cols-7 text-sm sm:grid-cols-[repeat(28,minmax(0,1fr))]",
      )}
    >
      {items.map((item) => {
        const current = item.key === active;
        return (
          <Link
            prefetch={false}
            key={item.label}
            href={`${statusHref({ letter: item.key })}#all`}
            aria-current={current ? "page" : undefined}
            className={cn(
              TILE_LINK,
              "py-2 text-center",
              current
                ? "bg-foreground! text-background! hover:bg-foreground!"
                : "text-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function pageWindow(page: number, pageCount: number): (number | null)[] {
  const pages = new Set([1, pageCount, page - 1, page, page + 1]);
  const sorted = [...pages]
    .filter((p) => p >= 1 && p <= pageCount)
    .sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (typeof prev === "number" && p - prev > 1) out.push(null);
    out.push(p);
  }
  return out;
}

export function StatusPagination({
  page,
  pageCount,
  q,
  letter,
}: {
  page: number;
  pageCount: number;
  q: string;
  letter: string | null;
}) {
  if (pageCount <= 1) return null;
  const href = (p: number) => `${statusHref({ q, letter, page: p })}#all`;
  return (
    <nav
      aria-label="Pagination"
      className={cn(TILE_GRID, "not-prose grid-cols-[auto_minmax(0,1fr)_auto]")}
    >
      {page > 1 ? (
        <Link
          prefetch={false}
          href={href(page - 1)}
          rel="prev"
          className={cn(TILE_LINK, "px-3 py-2")}
        >
          Previous
        </Link>
      ) : (
        <span className="text-muted-foreground px-3 py-2">Previous</span>
      )}
      <span className="flex flex-wrap items-center justify-center gap-1 px-2 py-1 tabular-nums">
        {pageWindow(page, pageCount).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} className="text-muted-foreground px-1">
              …
            </span>
          ) : (
            <Link
              prefetch={false}
              key={p}
              href={href(p)}
              aria-current={p === page ? "page" : undefined}
              className={cn(
                "px-2 py-1 no-underline!",
                p === page
                  ? "bg-foreground text-background"
                  : "text-foreground hover:bg-muted",
              )}
            >
              {p}
            </Link>
          ),
        )}
      </span>
      {page < pageCount ? (
        <Link
          prefetch={false}
          href={href(page + 1)}
          rel="next"
          className={cn(TILE_LINK, "px-3 py-2")}
        >
          Next
        </Link>
      ) : (
        <span className="text-muted-foreground px-3 py-2">Next</span>
      )}
    </nav>
  );
}

/** Placeholder while a status block's data streams in. */
export function StatusSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="not-prose flex flex-col gap-3" aria-busy="true">
      <div className="bg-muted h-8 w-48 animate-pulse motion-reduce:animate-none" />
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="bg-muted/60 h-16 w-full animate-pulse motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

export function AgentHint({
  markdownPath,
  prompt,
}: {
  markdownPath: string;
  /** What a reader pastes into an assistant to ask about this page. */
  prompt: string;
}) {
  return (
    <p
      data-slot="agent-hint"
      className="not-prose text-muted-foreground m-0 text-sm"
    >
      For agents: this page as Markdown at{" "}
      <a
        className="text-foreground underline underline-offset-4"
        href={markdownPath}
      >
        {markdownPath}
      </a>
      , or as tools on the MCP server at{" "}
      <a
        className="text-foreground underline underline-offset-4"
        href="/mcp/status"
      >
        /mcp/status
      </a>
      . <AgentPromptCopy prompt={prompt} />
    </p>
  );
}

/** The page column of a status route: prose with its blocks spaced as sections. */
export function StatusPage({
  className,
  ...props
}: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="status-page"
      className={cn(
        "prose dark:prose-invert mb-12 flex max-w-none flex-col gap-10",
        className,
      )}
      {...props}
    />
  );
}

/** Shown when a page's main read failed; `onRetry` runs the read again. */
export function StatusPageError({
  children,
  onRetry,
}: {
  children: React.ReactNode;
  onRetry: () => void;
}) {
  return (
    <section className="prose dark:prose-invert mb-12 max-w-none" role="alert">
      <p className="text-muted-foreground">{children}</p>
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </section>
  );
}

export function StatusPageLoading({ children }: { children: React.ReactNode }) {
  return (
    <section className="prose dark:prose-invert mb-12 max-w-none">
      <p className="text-muted-foreground">{children}</p>
    </section>
  );
}

const TITLE_SPACING = {
  none: "m-0!",
  byline: "mb-1!",
} as const;

export function StatusTitle({
  className,
  spacing = "none",
  ...props
}: React.ComponentProps<"h1"> & { spacing?: keyof typeof TITLE_SPACING }) {
  return (
    <h1
      data-slot="status-title"
      className={cn(TITLE_SPACING[spacing], className)}
      {...props}
    />
  );
}

/** Holds a title and its byline so the column gap does not split them. */
export function StatusTitleGroup(props: React.ComponentProps<"div">) {
  return <div data-slot="status-title-group" {...props} />;
}

/** A paragraph in the prose flow of a status page, without the article margins. */
export function StatusLead({
  className,
  tone,
  size,
  ...props
}: React.ComponentProps<"p"> & { tone?: "muted"; size?: "sm" }) {
  return (
    <p
      data-slot="status-lead"
      className={cn(
        "m-0!",
        tone === "muted" && "text-muted-foreground",
        size === "sm" && "text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function StatusTotals({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="status-totals"
      className={cn(
        "not-prose text-muted-foreground m-0 text-sm tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

export function StatusBanner({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <ContentBoxContainer className="not-prose px-3 py-2 text-sm">
      <CustomLink
        href={href}
        className="font-medium underline-offset-4 hover:underline"
      >
        {children}
      </CustomLink>
    </ContentBoxContainer>
  );
}

export function StatusCallout({
  className,
  ...props
}: React.ComponentProps<typeof ContentBoxContainer>) {
  return (
    <ContentBoxContainer
      className={cn(
        "not-prose bg-muted/30 flex flex-col items-start gap-3",
        className,
      )}
      {...props}
    />
  );
}

export function StatusCalloutTitle({
  className,
  ...props
}: React.ComponentProps<typeof ContentBoxTitle>) {
  return (
    <ContentBoxTitle className={cn("m-0! text-lg", className)} {...props} />
  );
}

export function StatusCalloutDescription({
  className,
  ...props
}: React.ComponentProps<typeof ContentBoxDescription>) {
  return (
    <ContentBoxDescription
      className={cn("m-0! text-sm", className)}
      {...props}
    />
  );
}

export function StatusCalloutLink({
  className,
  ...props
}: React.ComponentProps<typeof CustomLink>) {
  return (
    <CustomLink className={cn("underline-offset-4", className)} {...props} />
  );
}

export function StatusSearchForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  return (
    <form
      role="search"
      data-slot="status-search-form"
      className={cn("not-prose my-0!", className)}
      {...props}
    />
  );
}

export function StatusSearchGroup({
  className,
  ...props
}: React.ComponentProps<typeof InputGroup>) {
  return (
    <InputGroup
      className={cn(
        "h-10! rounded-none ps-1 pe-2 text-base md:text-base",
        className,
      )}
      {...props}
    />
  );
}

export function StatusSearchShortcut({ children }: { children: string }) {
  return (
    <InputGroupAddon align="inline-end">
      <kbd className="border-border bg-muted text-muted-foreground hidden rounded-none! border px-1.5 py-0.5 font-mono text-[10px] sm:inline-block">
        {children}
      </kbd>
    </InputGroupAddon>
  );
}
