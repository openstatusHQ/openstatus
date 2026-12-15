import { HIGHLIGHT_THRESHOLDS } from "@/data/history-highlight.client";
import { HISTORY_PERIODS } from "@/data/uptime-history.client";

import { pickNumber } from "./options";

/** What both History images take from their tab. */
export function parseHistoryShareOptions(query: URLSearchParams) {
  return {
    /** months of history; absent, the tab's own default */
    months: pickNumber(HISTORY_PERIODS, query.get("months")),
    /** the highlight the viewer picked on the tab, if any */
    threshold: pickNumber(HIGHLIGHT_THRESHOLDS, query.get("threshold")),
  };
}

/** The subtitle both History images share: what, how far back, and how it is colored. */
export function historyShareSubtitle({
  lead,
  months,
  threshold,
  timeZone,
}: {
  lead: string;
  /** the months the image shows, which can be fewer than were asked for */
  months: number;
  threshold: number | null;
  /** the zone the months are cut in */
  timeZone: string;
}) {
  return [
    `${lead} · Last ${months} ${months === 1 ? "month" : "months"} (${timeZone})`,
    ...(threshold === null ? [] : [`green at ${threshold}% or above`]),
  ].join(" · ");
}

/** The History tabs show example data on a plan without history; that is not for sharing. */
export const historyShareUnavailable = () =>
  new Response("Uptime history is not part of this plan.", { status: 403 });
