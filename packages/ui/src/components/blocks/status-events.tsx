"use client";

import { useStatusBlocksLabels } from "@openstatus/ui/components/blocks/status-i18n";
import { StatusTimestamp } from "@openstatus/ui/components/blocks/status-timestamp";
import type {
  StatusReportImpact,
  StatusReportUpdate,
} from "@openstatus/ui/components/blocks/status.types";
import {
  getMaintenanceStatus,
  worstStatusReportImpact,
} from "@openstatus/ui/components/blocks/status.utils";
import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@openstatus/ui/components/ui/hover-card";
import { Separator } from "@openstatus/ui/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { Slot } from "@radix-ui/react-slot";
import { formatDistanceStrict } from "date-fns";
import { Check } from "lucide-react";
import { useEffect, useReducer } from "react";

// ============================================================================
// Container Components
// ============================================================================

/**
 * StatusEventGroup - Root container for status events and incident reports
 *
 * Provides a vertical flex container with consistent spacing (gap-4) for
 * displaying a feed of status events, incident reports, and maintenance notices.
 * The component includes ARIA role="feed" for accessibility.
 *
 * @example
 * ```tsx
 * <StatusEventGroup>
 *   <StatusEvent>
 *     // First incident...
 *   </StatusEvent>
 *   <StatusEvent>
 *     // Second incident...
 *   </StatusEvent>
 * </StatusEventGroup>
 * ```
 *
 * @see StatusEvent - For individual event items
 */
export function StatusEventGroup({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-group"
      className={cn("flex flex-col gap-4", className)}
      role="feed"
      aria-label="Status events and updates"
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * StatusEvent - Individual event container within StatusEventGroup
 *
 * Container for a single event (incident, report, or maintenance) with relative
 * positioning to support absolutely positioned date aside elements.
 *
 * @example
 * ```tsx
 * <StatusEvent>
 *   <StatusEventAside>
 *     <StatusEventDate date={new Date()} />
 *   </StatusEventAside>
 *   <StatusEventContent>
 *     <StatusEventTitle>API Outage</StatusEventTitle>
 *     // Event details...
 *   </StatusEventContent>
 * </StatusEvent>
 * ```
 */
export function StatusEvent({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event"
      className={cn("relative flex flex-col gap-2", className)}
      {...props}
    >
      {children}
    </div>
  );
}

// ============================================================================
// Content Components
// ============================================================================

/**
 * StatusEventContent - Main content container for event details
 *
 * Provides a hoverable container with rounded borders and muted background on hover.
 * The hoverable behavior can be disabled for non-interactive events.
 *
 * @param hoverable - Whether to show hover effects (default: true)
 *
 * @example
 * ```tsx
 * <StatusEventContent>
 *   <StatusEventTitle>Database Maintenance</StatusEventTitle>
 *   <p>Scheduled maintenance from 2-4 AM UTC</p>
 * </StatusEventContent>
 * ```
 */
export function StatusEventContent({
  className,
  hoverable = true,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  hoverable?: boolean;
}) {
  return (
    <div
      data-slot="status-event-content"
      data-hoverable={hoverable}
      className={cn(
        "group -mx-3 -my-2 flex flex-col gap-2 rounded-lg border border-transparent px-3 py-2",
        "data-[hoverable=true]:hover:border-border/50 data-[hoverable=true]:hover:bg-muted/50 data-[hoverable=true]:hover:cursor-pointer",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * StatusEventTitle - Title for status events
 *
 * Displays the event title in medium-weight font, typically used for incident
 * names or maintenance titles.
 *
 * @example
 * ```tsx
 * <StatusEventTitle>API Gateway Outage</StatusEventTitle>
 * ```
 */
export function StatusEventTitle({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-title"
      className={cn("font-medium", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * StatusEventTitleCheck - Resolved status indicator with tooltip
 *
 * Displays a green check icon in a circular badge with a tooltip explaining
 * that the report has been resolved. Typically displayed next to event titles.
 *
 * @example
 * ```tsx
 * <div className="flex items-center gap-2">
 *   <StatusEventTitle>API Outage</StatusEventTitle>
 *   <StatusEventTitleCheck />
 * </div>
 * ```
 */
export function StatusEventTitleCheck({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const labels = useStatusBlocksLabels();
  return (
    <div
      data-slot="status-event-title-check"
      className={cn("flex items-center pl-1", className)}
      {...props}
    >
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger aria-label={labels.reportResolved}>
            <div className="border-success/20 bg-success/10 text-success rounded-full border p-0.5">
              <Check className="size-3 shrink-0" aria-hidden="true" />
            </div>
          </TooltipTrigger>
          <TooltipContent>
            <p>{labels.reportResolved}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}

// ============================================================================
// Affected Services Components
// ============================================================================

/**
 * StatusEventAffected - Container for affected service badges
 *
 * Displays a wrapping flex container for StatusEventAffectedBadge components,
 * showing which services were impacted by an incident.
 *
 * @example
 * ```tsx
 * <StatusEventAffected>
 *   <StatusEventAffectedBadge>API</StatusEventAffectedBadge>
 *   <StatusEventAffectedBadge>Database</StatusEventAffectedBadge>
 *   <StatusEventAffectedBadge>CDN</StatusEventAffectedBadge>
 * </StatusEventAffected>
 * ```
 */
export function StatusEventAffected({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-affected"
      className={cn("flex flex-wrap gap-1", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * StatusEventAffectedBadge - Badge for individual affected service
 *
 * Displays a small secondary-style badge representing a single affected service.
 * Uses a smaller font size (text-[10px]) for compact display.
 *
 * @example
 * ```tsx
 * <StatusEventAffectedBadge>REST API</StatusEventAffectedBadge>
 * ```
 */
export function StatusEventAffectedBadge({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <Badge
      data-slot="status-event-affected-badge"
      variant="secondary"
      className={cn("text-[10px]", className)}
      {...props}
    >
      {children}
    </Badge>
  );
}

// ============================================================================
// Date/Time Components
// ============================================================================

/**
 * StatusEventDate - Date display with relative time badge
 *
 * Displays a formatted date with a relative time badge (e.g., "2 days ago").
 * For future dates, the badge is highlighted in info color. The layout is
 * responsive: horizontal on mobile (gap-2), vertical on desktop (flex-col).
 *
 * @param date - The event date to display
 *
 * @example
 * ```tsx
 * <StatusEventDate date={new Date("2024-01-15")} />
 * // Displays: "Jan 15, 2024" with "2 days ago" badge
 * ```
 */
export function StatusEventDate({
  className,
  date,
  ...props
}: React.ComponentProps<"div"> & {
  date: Date;
}) {
  const labels = useStatusBlocksLabels();
  const isFuture = date > new Date();
  const distance = formatDistanceStrict(date, new Date(), { addSuffix: true });
  return (
    <div
      data-slot="status-event-date"
      className={cn("flex gap-2 lg:flex-col", className)}
      {...props}
    >
      <div className="text-foreground font-medium">
        {labels.formatDateShort(date)}
      </div>{" "}
      <Badge
        data-slot="status-event-date-badge"
        variant="secondary"
        className={cn(
          "text-[10px]",
          isFuture ? "bg-info text-background dark:text-foreground" : "",
        )}
      >
        {distance}
      </Badge>
    </div>
  );
}

/**
 * StatusEventAside - Sidebar date container (desktop only)
 *
 * Positions the date to the left of event content on desktop screens (lg breakpoint).
 * On mobile, it appears inline. Uses sticky positioning on desktop to keep dates
 * visible while scrolling through long events.
 *
 * @example
 * ```tsx
 * <StatusEvent>
 *   <StatusEventAside>
 *     <StatusEventDate date={incidentDate} />
 *   </StatusEventAside>
 *   <StatusEventContent>
 *     // Event content...
 *   </StatusEventContent>
 * </StatusEvent>
 * ```
 */
export function StatusEventAside({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-aside"
      className="border border-transparent lg:absolute lg:top-0 lg:right-full lg:mr-4 lg:h-full lg:w-max lg:min-w-28"
    >
      <div className={cn("lg:sticky lg:top-0 lg:left-0", className)} {...props}>
        {children}
      </div>
    </div>
  );
}

const impactTextClasses: Record<StatusReportImpact, string> = {
  operational: "text-success",
  degraded_performance: "text-warning",
  partial_outage: "text-warning",
  major_outage: "text-destructive",
};

/**
 * StatusEventTimelineImpact - Worst impact label for a timeline update
 *
 * Shows the most severe impact among the update's component changes. The label
 * is a hover card trigger listing each component's explicit impact.
 */
export function StatusEventTimelineImpact({
  changes,
  className,
  ...props
}: React.ComponentProps<"button"> & {
  changes: { name: string; impact: StatusReportImpact }[];
}) {
  const labels = useStatusBlocksLabels();
  const worst = worstStatusReportImpact(changes.map((c) => c.impact));
  return (
    <HoverCard openDelay={100} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          data-slot="status-event-timeline-impact"
          className={cn(
            "decoration-muted-foreground/30 hover:decoration-muted-foreground/60 font-mono text-xs font-medium underline decoration-dashed underline-offset-4",
            impactTextClasses[worst],
            className,
          )}
          {...props}
        >
          {labels.componentImpact[worst]}
        </button>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-auto min-w-48 p-3">
        <div className="flex flex-col gap-1.5">
          {changes.map((change, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-4 text-xs"
            >
              <span className="truncate">{change.name}</span>
              <span
                className={cn(
                  "shrink-0 font-mono",
                  impactTextClasses[change.impact],
                )}
              >
                {labels.componentImpact[change.impact]}
              </span>
            </div>
          ))}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

// ============================================================================
// Timeline Components
// ============================================================================

/**
 * StatusEventTimelineReport - Timeline of incident report updates
 *
 * Displays a chronological timeline of incident updates, sorted from newest to
 * oldest. Each update shows the status (investigating → identified → monitoring → resolved),
 * absolute timestamp and message. A resolved report also shows the time from
 * its first update to resolution on the latest update.
 *
 * @param updates - Array of report updates to display
 * @param withDot - Whether to show colored status dots (default: true)
 * @param maxUpdates - Maximum number of updates to display (optional, shows all if not specified)
 *
 * @example
 * ```tsx
 * <StatusEventTimelineReport
 *   updates={[
 *     {
 *       status: "resolved",
 *       message: "All services restored",
 *       date: new Date("2024-01-15T12:00:00Z")
 *     },
 *     {
 *       status: "monitoring",
 *       message: "Fix deployed, monitoring recovery",
 *       date: new Date("2024-01-15T11:45:00Z")
 *     },
 *     {
 *       status: "identified",
 *       message: "Root cause identified in database",
 *       date: new Date("2024-01-15T11:15:00Z")
 *     },
 *     {
 *       status: "investigating",
 *       message: "Investigating API timeouts",
 *       date: new Date("2024-01-15T11:00:00Z")
 *     }
 *   ]}
 * />
 * // Displays timeline with: "Resolved · January 15 at 12:00 PM (UTC) (1 hour)" → "Monitoring · …" → etc.
 * ```
 *
 * @see StatusEventTimelineReportUpdate - For individual update rendering
 */
export function StatusEventTimelineReport({
  className,
  updates,
  withDot = true,
  maxUpdates,
  renderMessage,
  ...props
}: React.ComponentProps<"div"> & {
  updates: StatusReportUpdate[];
  withDot?: boolean;
  maxUpdates?: number;
  renderMessage?: (message: string) => React.ReactNode;
}) {
  const sortedUpdates = [...updates].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  const displayedUpdates = maxUpdates
    ? sortedUpdates.slice(0, maxUpdates)
    : sortedUpdates;
  const latest = sortedUpdates[0];
  const firstUpdate = sortedUpdates[sortedUpdates.length - 1];
  const distance =
    sortedUpdates.length > 1 && latest.status === "resolved"
      ? formatDistanceStrict(firstUpdate.date, latest.date)
      : undefined;
  const resolvedDuration =
    distance && distance !== "0 seconds" ? `(${distance})` : undefined;

  return (
    <div
      data-slot="status-event-timeline-report"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    >
      {/* NOTE: make sure they are sorted by date */}
      {/* NOTE: no duration on the other updates: without a shared anchor it reads as "x ago". */}
      {displayedUpdates.map((update, index) => (
        <StatusEventTimelineReportUpdate
          key={index}
          report={update}
          duration={index === 0 ? resolvedDuration : undefined}
          withSeparator={index !== displayedUpdates.length - 1}
          withDot={withDot}
          isLast={index === displayedUpdates.length - 1}
          renderMessage={renderMessage}
        />
      ))}
    </div>
  );
}

/**
 * StatusEventTimelineReportUpdate - Single update entry in incident timeline
 *
 * Displays one update in the incident timeline with:
 * - Colored dot indicator (red=investigating, yellow=identified, blue=monitoring, green=resolved)
 * - Status label and timestamp (with StatusTimestamp for rich hover details)
 * - Duration text (e.g., "in 1 hour" or "15 minutes earlier")
 * - Update message
 * - Optional vertical separator line connecting to next update
 *
 * @param report - The update data (status, message, date)
 * @param duration - Optional duration text to display
 * @param withSeparator - Whether to show separator line to next update (default: true)
 * @param withDot - Whether to show colored status dot (default: true)
 * @param isLast - Whether this is the last update (affects bottom margin)
 *
 * @example
 * ```tsx
 * <StatusEventTimelineReportUpdate
 *   report={{
 *     status: "resolved",
 *     message: "All systems operational",
 *     date: new Date()
 *   }}
 *   duration="(in 45 minutes)"
 *   withSeparator={false}
 *   isLast={true}
 * />
 * ```
 *
 * @see StatusEventTimelineDot - For the colored dot indicator
 * @see StatusEventTimelineSeparator - For the connecting line
 */
export function StatusEventTimelineReportUpdate({
  report,
  duration,
  withSeparator = true,
  withDot = true,
  isLast = false,
  renderMessage,
}: {
  report: StatusReportUpdate;
  withSeparator?: boolean;
  duration?: string;
  withDot?: boolean;
  isLast?: boolean;
  renderMessage?: (message: string) => React.ReactNode;
}) {
  const labels = useStatusBlocksLabels();
  return (
    <div
      data-slot="status-event-timeline-report-update"
      data-variant={report.status}
      className="group"
    >
      <div className="flex flex-row items-center justify-between gap-2">
        <div className="flex flex-row gap-4">
          {withDot ? (
            <div className="flex flex-col">
              <div className="flex h-5 flex-col items-center justify-center">
                <StatusEventTimelineDot />
              </div>
              {withSeparator ? <StatusEventTimelineSeparator /> : null}
            </div>
          ) : null}
          <div className={cn(isLast ? "mb-0" : "mb-2")}>
            <StatusEventTimelineTitle>
              <span>{labels.incidentStatus[report.status]}</span>{" "}
              {report.impactChanges?.length ? (
                <>
                  <span className="text-muted-foreground/70 mx-0.5">·</span>{" "}
                  <StatusEventTimelineImpact
                    changes={report.impactChanges}
                  />{" "}
                </>
              ) : null}
              <span className="text-muted-foreground/70 mx-0.5">·</span>{" "}
              <span className="text-muted-foreground font-mono text-xs">
                <StatusTimestamp date={report.date} variant="rich" asChild>
                  <span>{labels.formatDateTime(report.date)}</span>
                </StatusTimestamp>
              </span>{" "}
              {duration ? (
                <span className="text-muted-foreground/70 font-mono text-xs">
                  {duration}
                </span>
              ) : null}
            </StatusEventTimelineTitle>
            <StatusEventTimelineMessage>
              {report.message.trim() === "" ? (
                <span className="text-muted-foreground/70">-</span>
              ) : renderMessage ? (
                renderMessage(report.message)
              ) : (
                <span>{report.message}</span>
              )}
            </StatusEventTimelineMessage>
          </div>
        </div>
      </div>
    </div>
  );
}

interface StatusMaintenanceUpdate {
  /** Fallback body when no `maintenanceUpdates` are given. */
  message?: string;
  from: Date;
  to: Date;
  maintenanceUpdates?: {
    id: number;
    date: Date;
    message: string;
  }[];
}

// setTimeout overflows past 2^31-1 ms and would fire immediately.
const MAX_TIMEOUT = 2 ** 31 - 1;

/** `getMaintenanceStatus`, re-evaluated when `from` or `to` passes. */
function useMaintenanceStatus(maintenance: { from: Date; to: Date }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const from = maintenance.from.getTime();
  const to = maintenance.to.getTime();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const now = Date.now();
      const next = [from, to].find((t) => t > now);
      if (next === undefined) return;
      timer = setTimeout(
        () => {
          rerender();
          arm();
        },
        // 1 ms past the boundary: firing exactly on it would still read the old status
        Math.min(next - now + 1, MAX_TIMEOUT),
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, [from, to]);

  return getMaintenanceStatus(maintenance);
}

/**
 * StatusEventTimelineMaintenance - Timeline entry for maintenance windows
 *
 * Displays a maintenance window with its status (Scheduled, In progress,
 * Completed), date range and duration. The
 * oldest update is the announcement and later ones follow as dated notes;
 * `message` is only used when no updates are given.
 * Uses a blue dot indicator to distinguish from incident updates.
 *
 * The date range is formatted and split to allow individual StatusTimestamp
 * components for each date, providing rich hover details.
 *
 * @param maintenance - The maintenance data (message, from, to dates)
 * @param withDot - Whether to show the maintenance dot (default: true)
 *
 * @example
 * ```tsx
 * <StatusEventTimelineMaintenance
 *   maintenance={{
 *     message: "Upgrading to PostgreSQL 15",
 *     from: new Date("2024-01-20T02:00:00Z"),
 *     to: new Date("2024-01-20T04:00:00Z")
 *   }}
 * />
 * // Displays: [●] Completed · Jan 20, 2:00 AM - 4:00 AM (for 2 hours)
 * //           Upgrading to PostgreSQL 15
 * ```
 *
 * @see StatusEventTimelineDot - For the colored indicator
 * @see StatusTimestamp - For rich timestamp hover cards
 */
export function StatusEventTimelineMaintenance({
  maintenance,
  withDot = true,
  renderMessage,
}: {
  maintenance: StatusMaintenanceUpdate;
  withDot?: boolean;
  renderMessage?: (message: string) => React.ReactNode;
}) {
  const labels = useStatusBlocksLabels();
  const duration = formatDistanceStrict(maintenance.from, maintenance.to);
  const status = useMaintenanceStatus(maintenance);
  const { from, to } = labels.formatDateRangeParts(
    maintenance.from,
    maintenance.to,
  );
  // chronological: the oldest update is the announcement, notes follow it;
  // dates have second precision, so the id breaks ties
  const [announcement, ...updates] = [
    ...(maintenance.maintenanceUpdates ?? []),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);
  const body = announcement?.message ?? maintenance.message ?? "";
  const renderBody = (message: string) =>
    message.trim() === "" ? (
      <span className="text-muted-foreground/70">-</span>
    ) : renderMessage ? (
      renderMessage(message)
    ) : (
      message
    );

  return (
    <div
      data-slot="status-event-timeline-maintenance"
      data-variant="maintenance"
      className="group"
    >
      <div className="flex flex-row gap-4">
        {withDot ? (
          <div className="flex flex-col">
            <div className="flex h-5 flex-col items-center justify-center">
              <StatusEventTimelineDot />
            </div>
            {updates.length > 0 ? <StatusEventTimelineSeparator /> : null}
          </div>
        ) : null}
        <div className={cn(updates.length > 0 ? "mb-2" : "mb-0")}>
          <StatusEventTimelineTitle>
            <span>{labels.maintenanceStatus[status]}</span>{" "}
            <span className="text-muted-foreground/70">·</span>{" "}
            <span className="text-muted-foreground font-mono text-xs">
              <StatusTimestamp date={maintenance.from} variant="rich" asChild>
                <span>{from}</span>
              </StatusTimestamp>
              {" - "}
              <StatusTimestamp date={maintenance.to} variant="rich" asChild>
                <span>{to}</span>
              </StatusTimestamp>
            </span>{" "}
            {duration ? (
              <span className="text-muted-foreground/70 font-mono text-xs">
                {labels.durationFor(duration)}
              </span>
            ) : null}
          </StatusEventTimelineTitle>
          <StatusEventTimelineMessage>
            {renderBody(body)}
          </StatusEventTimelineMessage>
        </div>
      </div>
      {updates.map((update, index) => (
        <div
          key={`${update.date.getTime()}-${index}`}
          className="flex flex-row gap-4"
        >
          {withDot ? (
            <div className="flex flex-col">
              <div className="flex h-5 flex-col items-center justify-center">
                <StatusEventTimelineDot />
              </div>
              {index !== updates.length - 1 ? (
                <StatusEventTimelineSeparator />
              ) : null}
            </div>
          ) : null}
          <div className={cn(index === updates.length - 1 ? "mb-0" : "mb-2")}>
            <StatusEventTimelineTitle>
              <span className="text-muted-foreground font-mono text-xs">
                <StatusTimestamp date={update.date} variant="rich" asChild>
                  <span>{labels.formatDateTime(update.date)}</span>
                </StatusTimestamp>
              </span>
            </StatusEventTimelineTitle>
            <StatusEventTimelineMessage>
              {renderBody(update.message)}
            </StatusEventTimelineMessage>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * StatusEventTimelineTitle - Title line for timeline entries
 *
 * Displays the title line of timeline entries with medium font weight,
 * typically containing status label, timestamp, and duration.
 *
 * @example
 * ```tsx
 * <StatusEventTimelineTitle>
 *   <span>Resolved</span> · <span>Jan 15, 10:30 AM</span>
 * </StatusEventTimelineTitle>
 * ```
 */
export function StatusEventTimelineTitle({
  className,
  children,
  asChild,
  ...props
}: React.ComponentProps<"div"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "div";
  return (
    <Comp
      data-slot="status-event-timeline-title"
      className={cn("text-foreground text-sm font-medium", className)}
      {...props}
    >
      {children}
    </Comp>
  );
}

/**
 * StatusEventTimelineMessage - Message content for timeline entries
 *
 * Displays the update message in monospace font with muted color and
 * consistent padding.
 *
 * @example
 * ```tsx
 * <StatusEventTimelineMessage>
 *   We have identified the root cause and deployed a fix
 * </StatusEventTimelineMessage>
 * ```
 */
export function StatusEventTimelineMessage({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-timeline-message"
      className={cn(
        "text-muted-foreground py-1.5 font-mono text-sm",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * StatusEventTimelineDot - Colored status indicator dot
 *
 * Displays a small circular dot with color based on the parent's data-variant:
 * - investigating: Red (destructive)
 * - identified: Yellow (warning)
 * - monitoring: Blue (info)
 * - resolved: Green (success)
 * - maintenance: Blue (info)
 *
 * @example
 * ```tsx
 * <div data-variant="resolved">
 *   <StatusEventTimelineDot />
 *   // Displays green dot
 * </div>
 * ```
 */
export function StatusEventTimelineDot({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-event-timeline-dot"
      className={cn(
        "bg-muted size-2.5 shrink-0 rounded-lg",
        "group-data-[variant=resolved]:bg-success",
        "group-data-[variant=monitoring]:bg-info",
        "group-data-[variant=identified]:bg-warning",
        "group-data-[variant=investigating]:bg-destructive",
        "group-data-[variant=maintenance]:bg-info",
        className,
      )}
      {...props}
    />
  );
}

/**
 * StatusEventTimelineSeparator - Vertical line connecting timeline entries
 *
 * Displays a vertical separator line between timeline updates, colored to match
 * the status of the update it's connected to. Uses the same color scheme as
 * StatusEventTimelineDot.
 *
 * @example
 * ```tsx
 * <div data-variant="monitoring">
 *   <StatusEventTimelineDot />
 *   <StatusEventTimelineSeparator />
 *   // Displays blue connecting line
 * </div>
 * ```
 */
export function StatusEventTimelineSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="status-event-timeline-separator"
      orientation="vertical"
      className={cn(
        "mx-auto flex-1",
        "group-data-[variant=resolved]:bg-success",
        "group-data-[variant=monitoring]:bg-info",
        "group-data-[variant=identified]:bg-warning",
        "group-data-[variant=investigating]:bg-destructive",
        "group-data-[variant=maintenance]:bg-info",
        className,
      )}
      {...props}
    />
  );
}
