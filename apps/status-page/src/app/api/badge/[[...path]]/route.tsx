import { cachedRead } from "@openstatus/api/src/read-cache";
import { getStatus, type Status } from "@openstatus/react";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

import { stripHostPort } from "@/lib/domain";
import { badgeCacheControl } from "@/lib/http/public-cache-control";
import { getCachedPageIndexing } from "@/lib/proxy/cached-page-row";
import { resolveRoute } from "@/lib/resolve-route";

export const runtime = "nodejs";

const BADGE_STATUS_TTL_SECONDS = 30;

const getCachedBadgeStatus = cachedRead(
  "badge:status:v1",
  (slug: string) => getStatus(slug),
  BADGE_STATUS_TTL_SECONDS,
  { shouldCache: (res) => res.status !== "unknown" },
);

// Keep the `label` size within a maximum of 'Operational' to stay within the `SIZE` restriction
const v1StatusDictionary: Record<Status, { label: string; color: string }> = {
  operational: {
    label: "Operational",
    color: "bg-green-500",
  },
  degraded_performance: {
    label: "Degraded",
    color: "bg-yellow-500",
  },
  partial_outage: {
    label: "Outage",
    color: "bg-yellow-500",
  },
  major_outage: {
    label: "Outage",
    color: "bg-red-500",
  },
  unknown: {
    label: "Unknown",
    color: "bg-gray-500",
  },
  incident: {
    label: "Incident",
    color: "bg-yellow-500",
  },
  under_maintenance: {
    label: "Maintenance",
    color: "bg-blue-500",
  },
} as const;

const V1_SIZE: Record<string, { width: number; height: number }> = {
  sm: { width: 120, height: 34 },
  md: { width: 160, height: 46 },
  lg: { width: 200, height: 56 },
  xl: { width: 240, height: 68 },
};

const V1_TEXT_SIZE: Record<string, string> = {
  sm: "text-sm",
  md: "text-base",
  lg: "text-lg",
  xl: "text-xl",
};

const v2StatusDictionary: Record<Status, { label: string; hexColor: string }> =
  {
    operational: {
      label: "All Systems Operational",
      hexColor: "#10b981",
    },
    degraded_performance: {
      label: "Degraded Performance",
      hexColor: "#f59e0b",
    },
    partial_outage: {
      label: "Partial Outage",
      hexColor: "#f59e0b",
    },
    major_outage: {
      label: "Major Outage",
      hexColor: "#ef4444",
    },
    unknown: {
      label: "Unknown",
      hexColor: "#6b7280",
    },
    incident: {
      label: "Ongoing Incident",
      hexColor: "#f59e0b",
    },
    under_maintenance: {
      label: "Under Maintenance",
      hexColor: "#3b82f6",
    },
  } as const;

const V2_SIZE: Record<
  string,
  {
    height: number;
    padding: number;
    gap: number;
    radius: number;
    fontSize: number;
  }
> = {
  sm: { height: 34, padding: 8, gap: 12, radius: 4, fontSize: 12 },
  md: { height: 46, padding: 8, gap: 12, radius: 4, fontSize: 14 },
  lg: { height: 56, padding: 12, gap: 16, radius: 6, fontSize: 16 },
  xl: { height: 68, padding: 12, gap: 16, radius: 6, fontSize: 18 },
};

function bySize<T>(sizes: Record<string, T>, size: string | null): T {
  return size && Object.hasOwn(sizes, size) ? sizes[size] : sizes.sm;
}

function getTextWidth(text: string, fontSize: number): number {
  const monoCharWidthRatio = 0.6;
  return text.length * monoCharWidthRatio * fontSize;
}

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ path?: string[] }> },
) {
  const { path = [] } = await props.params;
  const isV2 = path.at(-1) === "v2";
  const prefixSegments = isV2 ? path.slice(0, -1) : path;
  const syntheticPathname =
    prefixSegments.length > 0 ? `/${prefixSegments.join("/")}` : "/";

  const host = stripHostPort(req.headers.get("x-forwarded-host"));
  const urlHost = stripHostPort(req.nextUrl.host) ?? req.nextUrl.host;
  const route = resolveRoute({
    host,
    urlHost: host ?? urlHost,
    pathname: syntheticPathname,
  });

  const row = route ? await getCachedPageIndexing(route.prefix) : null;
  // The public API answers `unknown` for a missing or gated page: skip the call.
  const { status } =
    row?.accessType === "public"
      ? await getCachedBadgeStatus(row.slug)
      : { status: "unknown" as const };

  if (isV2) {
    const theme = req.nextUrl.searchParams.get("theme") ?? "light";
    const variant = req.nextUrl.searchParams.get("variant") ?? "default";
    const size = req.nextUrl.searchParams.get("size");

    const { height, padding, gap, radius, fontSize } = bySize(V2_SIZE, size);
    const { label, hexColor } = v2StatusDictionary[status];
    const textWidth = getTextWidth(label, fontSize);
    const width = Math.ceil(padding + textWidth + gap + radius * 2 + padding);

    const textColor = theme === "dark" ? "#d1d5db" : "#374151";
    const bgColor = theme === "dark" ? "#111827" : "#ffffff";
    const borderColor = variant === "outline" ? "#d1d5db" : "transparent";

    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="0.5" y="0.5" width="${width - 1}" height="${
      height - 1
    }"  fill="${bgColor}" stroke="${borderColor}" stroke-width="1" rx="${radius}" ry="${radius}" />
      <text x="${padding}" y="50%" dominant-baseline="middle"
            font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace" font-size="${fontSize}" font-weight="600" fill="${textColor}">
        ${label}
      </text>
      <circle cx="${width - padding - radius}" cy="${
        height / 2
      }" r="${radius}" fill="${hexColor}"/>
    </svg>
  `;

    return new Response(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": badgeCacheControl(status),
      },
    });
  }

  const theme = req.nextUrl.searchParams.get("theme");
  const size = req.nextUrl.searchParams.get("size");
  const s = bySize(V1_SIZE, size);
  const textSize = bySize(V1_TEXT_SIZE, size);
  const { label, color } = v1StatusDictionary[status];
  const light = "border-gray-200 text-gray-700 bg-white";
  const dark = "border-gray-800 text-gray-300 bg-gray-900";

  return new ImageResponse(
    <div
      tw={`flex items-center justify-center rounded-md border px-3 py-1 ${textSize} ${
        theme === "dark" ? dark : light
      }`}
      style={{ ...s }}
    >
      {label}
      <div tw={`flex h-2 w-2 rounded-full ml-2 ${color}`} />
    </div>,
    {
      ...s,
      headers: { "Cache-Control": badgeCacheControl(status) },
    },
  );
}
