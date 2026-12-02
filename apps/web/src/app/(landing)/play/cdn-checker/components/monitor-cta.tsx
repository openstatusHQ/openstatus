"use client";

import type { CdnProvider } from "@openstatus/header-analysis";

import { useCdnChecker } from "@/app/(landing)/play/cdn-checker/client";
import { ToolButtonLink } from "@/components/content/tool/form";
import {
  ToolCta,
  ToolCtaAction,
  ToolCtaBody,
  ToolCtaTitle,
  ToolNote,
} from "@/components/content/tool/page";
import { APP_URL } from "@/lib/metadata/shared-metadata";

// keys in Go-canonical casing: the checker matches header assertions by
// exact key (apps/checker/pkg/assertions), not case-insensitively
const CACHE_ASSERTION: Partial<
  Record<
    CdnProvider,
    { key: string; compare: "eq" | "contains"; target: string }
  >
> = {
  cloudflare: { key: "Cf-Cache-Status", compare: "eq", target: "HIT" },
  vercel: { key: "X-Vercel-Cache", compare: "eq", target: "HIT" },
  cloudfront: { key: "X-Cache", compare: "contains", target: "Hit" },
  fastly: { key: "X-Cache", compare: "contains", target: "HIT" },
  akamai: { key: "X-Cache", compare: "contains", target: "HIT" },
};

export function MonitorCta() {
  const { summary, checkedUrl } = useCdnChecker();

  if (!summary || !checkedUrl) return null;

  const uncached = summary.uncachedRegions.length;
  const unreachable = summary.unreachableRegions.length;
  const assertion = summary.cdn ? CACHE_ASSERTION[summary.cdn] : undefined;

  const params = new URLSearchParams({ url: checkedUrl, ref: "cdn-checker" });
  if (assertion) {
    params.set("assertionHeaderKey", assertion.key);
    params.set("assertionHeaderCompare", assertion.compare);
    params.set("assertionHeaderValue", assertion.target);
  }

  return (
    <ToolCta>
      <ToolCtaBody>
        <ToolCtaTitle>
          {uncached > 0
            ? `Your CDN is not serving from cache in ${uncached} ${
                uncached === 1 ? "region" : "regions"
              }.`
            : unreachable > 0
              ? `Caching looks healthy in the regions that responded (${unreachable} unreachable).`
              : "Caching looks healthy — keep it that way."}
        </ToolCtaTitle>
        <ToolNote flush>
          {uncached > 0
            ? "Monitor cache status and edge latency continuously and get alerted when caching breaks. Free."
            : "Monitor this URL and get alerted the moment a region stops caching. Free."}
          {assertion
            ? ` The monitor comes pre-filled with a ${assertion.key} assertion.`
            : null}
        </ToolNote>
      </ToolCtaBody>
      <ToolCtaAction>
        <ToolButtonLink
          href={`${APP_URL}/monitors/create?${params.toString()}`}
        >
          Monitor this URL
        </ToolButtonLink>
      </ToolCtaAction>
    </ToolCta>
  );
}
