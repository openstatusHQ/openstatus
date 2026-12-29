"use client";

import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";

import { cardStripClassName } from "@/components/common/card/card";
import { Link } from "@/components/common/link/link";
import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { UserAvatar } from "@/components/common/user-avatar";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatEventDate, inTimeZone } from "@/lib/formatter";
import { cn } from "@/lib/utils";

/**
 * Event rows: one line when wide, two when narrow (quick actions move into the menu).
 * A container query on the list, so a sidebar narrowing the page folds it too.
 */
export function EventList({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="event-list"
      className={cn(
        "bg-card text-card-foreground @container divide-y rounded-lg border",
        className,
      )}
      {...props}
    />
  );
}

/** Last row: a full-width button that reveals more. */
export function EventListMore({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <li data-slot="event-list-more">
      <button
        type="button"
        className={cn(
          // the list's strip, as tall as one of its rows; the list's own
          // divider is the line above it
          cardStripClassName,
          "text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 min-h-11 w-full justify-center rounded-b-lg border-t-0 text-sm outline-none focus-visible:ring-[3px]",
          className,
        )}
        {...props}
      />
    </li>
  );
}

export function EventRow({
  className,
  layout = "grid",
  ...props
}: React.ComponentProps<"li"> & {
  /** `line`: a name and trailing figures on one line, without the event columns. */
  layout?: "grid" | "line";
}) {
  return (
    <li
      data-slot="event-row"
      className={cn(
        // min height = avatar row, so rows with and without actions (and an empty group) line up
        "group/row relative grid min-h-11 items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm first:rounded-t-lg last:rounded-b-lg",
        // the title link covers the row, so the row shows its focus (the truncated title would clip it)
        "has-[[data-slot=event-row-link]:focus-visible]:ring-ring/50 has-[[data-slot=event-row-link]:focus-visible]:ring-[3px] has-[[data-slot=event-row-link]:focus-visible]:ring-inset",
        // folded: actor and menu sit on the title line, the duration under them
        "grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] [grid-template-areas:'title_title_title_actor_menu'_'status_date_meta_duration_duration']",
        // fixed actor and duration columns so actions and avatars line up across rows, with or without an avatar ("10d 15h" fits)
        "@3xl:grid-cols-[5.5rem_7.5rem_minmax(0,1fr)_auto_1.5rem_4rem_auto] @3xl:[grid-template-areas:'date_status_content_actions_actor_duration_menu']",
        layout === "line" && "flex gap-x-2",
        className,
      )}
      {...props}
    />
  );
}

export function EventRowDate({
  date,
  timeZone,
  className,
  ...props
}: Omit<React.ComponentProps<"time">, "dateTime" | "children"> & {
  /** Without one the cell shows an em dash, so the columns still line up. */
  date?: Date | null;
  /** Show the day in this zone instead of the browser's. */
  timeZone?: string;
}) {
  // local-time text differs between server and browser
  const hydrated = useHydrated();
  if (!date) {
    return (
      <span
        data-slot="event-row-date"
        className={cn(
          "text-muted-foreground/50 font-mono text-xs [grid-area:date]",
          className,
        )}
      >
        —
      </span>
    );
  }
  return (
    <HoverCardTimestamp date={date} side="top" align="start">
      <time
        data-slot="event-row-date"
        dateTime={date.toISOString()}
        // focusable so the hover card opens from the keyboard
        tabIndex={0}
        className={cn(
          "text-muted-foreground focus-visible:ring-ring/50 relative z-10 rounded-sm font-mono text-xs whitespace-nowrap tabular-nums outline-none focus-visible:ring-[3px]",
          "[grid-area:date]",
          className,
        )}
        {...props}
      >
        {hydrated
          ? timeZone
            ? formatEventDate(
                inTimeZone(date, timeZone),
                inTimeZone(new Date(), timeZone),
              )
            : formatEventDate(date)
          : null}
      </time>
    </HoverCardTimestamp>
  );
}

/** Indicator plus a short label: `● Scheduled`, `▮▮▮ Major outage`. */
export function EventRowStatus({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="event-row-status"
      className={cn(
        "text-muted-foreground flex min-w-0 items-center gap-1.5 font-mono text-xs",
        // one line; a long label like "degraded performance" truncates.
        // Sentence case, whatever case the status arrives in
        "[&>span:last-child]:truncate [&>span:last-child]:first-letter:uppercase",
        "[grid-area:status]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * A status word with more behind it: dashed underline, and a tooltip with a
 * `title` line above the text as it was written.
 */
export function EventRowStatusTerm({
  title,
  note,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "title"> & {
  title: string;
  note?: string | null;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-slot="event-row-status-term"
          tabIndex={0}
          className={cn(
            "decoration-muted-foreground/50 focus-visible:ring-ring/50 relative z-10 underline decoration-dashed underline-offset-2 outline-none focus-visible:ring-[3px]",
            className,
          )}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        <p className="font-medium">{title}</p>
        <p className="break-words whitespace-pre-wrap">{note}</p>
      </TooltipContent>
    </Tooltip>
  );
}

// `contents` in a narrow list hands title and meta to the row grid; from
// `@3xl` it is the one flex cell holding both.
export function EventRowContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="event-row-content"
      className={cn(
        "contents @3xl:relative @3xl:flex @3xl:min-w-0 @3xl:items-baseline @3xl:gap-x-2 @3xl:[grid-area:content]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The row's title, linked when `href` is given. Blank text still renders the
 * link, with `empty` muted inside it, so the row can always be opened. The
 * link stretches over its content cell (the whole row when folded).
 */
export function EventRowTitle({
  href,
  empty = "No title",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"p">, "children"> & {
  href?: string;
  empty?: string;
  children: string;
}) {
  const blank = children.trim() === "";
  const text = blank ? (
    <span className="text-muted-foreground/50 font-normal">{empty}</span>
  ) : (
    children
  );
  return (
    <p
      data-slot="event-row-title"
      className={cn(
        // on one line the meta gives way before the title truncates
        "text-foreground min-w-0 truncate font-medium tabular-nums @3xl:max-w-full @3xl:shrink-0",
        "[grid-area:title]",
        className,
      )}
      {...props}
    >
      {href ? (
        <Link
          href={href}
          data-slot="event-row-link"
          className="outline-none after:absolute after:inset-0"
        >
          {text}
        </Link>
      ) : (
        text
      )}
    </p>
  );
}

/** Mono details; children are spans separated by a dot. Folded, it follows the date, so it leads with one too. */
export function EventRowMeta({
  className,
  children,
  ...props
}: React.ComponentProps<"p">) {
  // local times and `now`-relative text differ between server and browser
  const hydrated = useHydrated();
  return (
    <p
      data-slot="event-row-meta"
      className={cn(
        "text-muted-foreground min-w-0 truncate font-mono text-xs",
        "[&>*+*]:before:mx-1.5 [&>*+*]:before:content-['·']",
        // folded onto row 2 there is room for the first item only
        "@max-3xl:[&>*+*]:hidden",
        "not-empty:before:mr-1.5 not-empty:before:content-['·'] @3xl:not-empty:before:content-none",
        "[grid-area:meta]",
        className,
      )}
      {...props}
    >
      {hydrated ? children : null}
    </p>
  );
}

/** Leads the first meta item while the row is folded, where its actions are hidden. */
export function EventRowMetaFolded({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="event-row-meta-folded"
      className={cn("after:mx-1.5 after:content-['·'] @3xl:hidden", className)}
      {...props}
    />
  );
}

/** Quick actions, wide lists only; the menu carries the same when folded. */
export function EventRowActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="event-row-actions"
      className={cn(
        // h-7 buttons overhang into the padding instead of growing the row
        "relative z-10 -my-0.5 hidden items-center gap-1.5 @3xl:flex",
        "[grid-area:actions]",
        className,
      )}
      {...props}
    />
  );
}

/** A quick action; h-7 so it overhangs into the row padding. */
export function EventRowButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return <Button size="sm" className={cn("h-7", className)} {...props} />;
}

/** A quiet label in the actions slot, e.g. "Dashboard only". */
export function EventRowTag({
  className,
  ...props
}: React.ComponentProps<typeof Badge>) {
  return (
    <Badge
      variant="outline"
      className={cn("text-muted-foreground font-mono", className)}
      {...props}
    />
  );
}

type Actor = {
  name: string | null;
  email?: string | null;
  photoUrl?: string | null;
};

/**
 * Avatar of who holds the row's role (`label`). Nobody is a dashed ring,
 * unless the role is `optional`: then the slot just stays empty.
 */
export function EventRowActor({
  actor,
  label,
  optional = false,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  actor: Actor | null;
  label: string;
  optional?: boolean;
}) {
  const name = actor ? (actor.name ?? actor.email ?? "Unknown") : null;
  if (!actor && optional) {
    return <span data-slot="event-row-actor" className="[grid-area:actor]" />;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-slot="event-row-actor"
          tabIndex={0}
          className={cn(
            "focus-visible:ring-ring/50 relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-[3px]",
            !actor && "border-muted-foreground/50 border border-dashed",
            "[grid-area:actor]",
            className,
          )}
          {...props}
        >
          {actor ? (
            <UserAvatar
              name={name}
              src={actor.photoUrl}
              className="size-6 text-xs"
            />
          ) : null}
          <span className="sr-only">
            {name ? `${label}: ${name}` : `No ${label.toLowerCase()}`}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {name ? `${label}: ${name}` : `No ${label.toLowerCase()}`}
      </TooltipContent>
    </Tooltip>
  );
}

export function EventRowDuration({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  // open spans run until `now`, which moves between server and browser
  const hydrated = useHydrated();
  return (
    <span
      data-slot="event-row-duration"
      className={cn(
        "text-muted-foreground min-w-10 text-right font-mono text-xs whitespace-nowrap tabular-nums",
        "[grid-area:duration]",
        className,
      )}
      {...props}
    >
      {hydrated ? children : null}
    </span>
  );
}

export function EventRowMenu({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="event-row-menu"
      className={cn(
        "relative z-10 -my-1 flex justify-end",
        "[grid-area:menu]",
        className,
      )}
      {...props}
    />
  );
}
