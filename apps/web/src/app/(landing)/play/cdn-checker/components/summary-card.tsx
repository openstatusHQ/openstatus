"use client";

import { CDN_LABELS } from "@openstatus/header-analysis";

import { useCdnChecker } from "@/app/(landing)/play/cdn-checker/client";
import {
  ToolNote,
  ToolStat,
  ToolStatValue,
  ToolStats,
} from "@/components/content/tool/page";
import { regionFormatter } from "@/lib/checker/utils";

const UNCACHED_PREVIEW_COUNT = 6;

function ratioTone(cached: number, responded: number) {
  if (responded === 0) return "muted";
  const ratio = cached / responded;
  if (ratio >= 0.9) return "success";
  if (ratio >= 0.5) return "warning";
  return "destructive";
}

export function SummaryCard() {
  const { summary } = useCdnChecker();

  if (!summary) return null;

  const {
    cachedRegions,
    respondedRegions,
    uncachedRegions,
    unreachableRegions,
    cdn,
    mixedCdn,
    topology,
    topologyBasis,
  } = summary;

  return (
    <ToolStats>
      <ToolStat>
        <ToolNote flush>Cache hit ratio</ToolNote>
        <ToolStatValue
          tabular
          tone={ratioTone(cachedRegions, respondedRegions)}
        >
          {cachedRegions} / {respondedRegions}
        </ToolStatValue>
        <ToolNote flush>
          regions served from cache
          {unreachableRegions.length > 0
            ? ` (${unreachableRegions.length} unreachable)`
            : null}
        </ToolNote>
      </ToolStat>
      <ToolStat>
        <ToolNote flush>CDN</ToolNote>
        <ToolStatValue>{cdn ? CDN_LABELS[cdn] : "Not detected"}</ToolStatValue>
        <ToolNote flush>
          {mixedCdn
            ? "multiple providers detected"
            : topology !== "unknown"
              ? `${topology}${topologyBasis === "provider" ? " (inferred)" : ""}`
              : "topology unknown"}
        </ToolNote>
      </ToolStat>
      <ToolStat>
        <ToolNote flush>Uncached regions</ToolNote>
        {uncachedRegions.length === 0 ? (
          <ToolStatValue tone="success">None</ToolStatValue>
        ) : (
          <>
            <ToolStatValue tabular>{uncachedRegions.length}</ToolStatValue>
            <ToolNote flush relaxed>
              {uncachedRegions
                .slice(0, UNCACHED_PREVIEW_COUNT)
                .map((region) => regionFormatter(region, "short"))
                .join(", ")}
              {uncachedRegions.length > UNCACHED_PREVIEW_COUNT
                ? ` +${uncachedRegions.length - UNCACHED_PREVIEW_COUNT} more`
                : ""}
            </ToolNote>
          </>
        )}
        <ToolNote flush>
          {uncachedRegions.length > 0
            ? "MISS can mean first request — run again to confirm"
            : "caching looks healthy"}
        </ToolNote>
      </ToolStat>
    </ToolStats>
  );
}
