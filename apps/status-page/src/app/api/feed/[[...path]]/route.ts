import type { RouterOutputs } from "@openstatus/api";
import { resolveClientIp } from "@openstatus/services/page-access";
import { statusLabel } from "@openstatus/utils";
import { Feed } from "feed";
import { cookies, headers } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/base-url";
import { stripHostPort } from "@/lib/domain";
import { computeETag, isNotModified } from "@/lib/http/etag";
import { feedCacheControl } from "@/lib/http/public-cache-control";
import { resolveGate } from "@/lib/proxy/resolve-gate";
import { resolveRoute } from "@/lib/resolve-route";
import { getQueryClient, trpc } from "@/lib/trpc/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Page = NonNullable<RouterOutputs["statusPage"]["get"]>;
type FeedType = "rss" | "atom" | "json";

const PLAIN = "text/plain; charset=utf-8";

function textResponse(body: string, status: number) {
  return new NextResponse(body, {
    status,
    headers: { "Content-Type": PLAIN, "Cache-Control": "private, no-store" },
  });
}

function isFeedType(value: string | undefined): value is FeedType {
  return value === "rss" || value === "atom" || value === "json";
}

function resolveLastUpdated(page: Page): Date {
  let maxMs = Math.max(
    page.updatedAt?.getTime() ?? 0,
    page.createdAt?.getTime() ?? 0,
  );
  for (const m of page.maintenances ?? []) {
    maxMs = Math.max(
      maxMs,
      m.updatedAt?.getTime() ?? 0,
      m.createdAt?.getTime() ?? 0,
      m.from.getTime(),
    );
    for (const u of m.maintenanceUpdates ?? []) {
      maxMs = Math.max(maxMs, u.updatedAt?.getTime() ?? 0, u.date.getTime());
    }
  }
  for (const r of page.statusReports ?? []) {
    maxMs = Math.max(
      maxMs,
      r.updatedAt?.getTime() ?? 0,
      r.createdAt?.getTime() ?? 0,
    );
    for (const u of r.statusReportUpdates ?? []) {
      maxMs = Math.max(maxMs, u.updatedAt?.getTime() ?? 0, u.date.getTime());
    }
  }
  return new Date(maxMs);
}

function renderJsonFeed(page: Page, lastUpdated: Date): string {
  const payload = {
    title: page.title,
    description: page.description,
    status: page.status,
    updatedAt: lastUpdated,
    // @deprecated Use pageComponents instead
    monitors: page.monitors.map((monitor) => ({
      id: monitor.id,
      name: monitor.name,
      description: monitor.description,
      status: monitor.status,
    })),
    // New field - exposes the page component structure
    pageComponents: page.pageComponents.map((component) => ({
      id: component.id,
      name: component.name,
      description: component.description,
      monitorId: component.monitorId,
      order: component.order,
      groupId: component.groupId,
      groupOrder: component.groupOrder,
    })),
    pageComponentGroups: page.pageComponentGroups.map((group) => ({
      id: group.id,
      name: group.name,
    })),
    maintenances: page.maintenances.map((maintenance) => {
      const updates = [...(maintenance.maintenanceUpdates ?? [])].sort(
        (a, b) => b.date.getTime() - a.date.getTime() || b.id - a.id,
      );
      return {
        id: maintenance.id,
        name: maintenance.title,
        // @deprecated Use maintenanceUpdates instead - returning the newest update's message for backwards compatibility
        message: updates[0]?.message ?? maintenance.message,
        maintenanceUpdates: updates.map((update) => ({
          id: update.id,
          message: update.message,
          date: update.date,
          updatedAt: update.updatedAt,
        })),
        from: maintenance.from,
        to: maintenance.to,
        updatedAt: maintenance.updatedAt,
        // @deprecated Use components instead - returning monitor IDs for backwards compatibility
        monitors: maintenance.maintenancesToPageComponents
          .map((item) => item.pageComponent.monitorId)
          .filter((id): id is number => id !== null),
        // New field - references page component IDs
        pageComponents: maintenance.maintenancesToPageComponents.map(
          (item) => item.pageComponentId,
        ),
      };
    }),
    statusReports: page.statusReports.map((report) => ({
      id: report.id,
      title: report.title,
      updatedAt: report.updatedAt,
      status: report.status,
      // @deprecated Use components instead - returning monitor IDs for backwards compatibility
      monitors: report.statusReportsToPageComponents
        .map((item) => item.pageComponent.monitorId)
        .filter((id): id is number => id !== null),
      // New field - references page component IDs
      pageComponents: report.statusReportsToPageComponents.map(
        (item) => item.pageComponentId,
      ),
      statusReportUpdates: report.statusReportUpdates.map((update) => ({
        id: update.id,
        status: update.status,
        message: update.message,
        date: update.date,
        updatedAt: update.updatedAt,
      })),
    })),
  };

  return JSON.stringify(payload);
}

function renderXmlFeed(
  page: Page,
  type: "rss" | "atom",
  baseUrl: string,
  lastUpdated: Date,
): string {
  const feed = new Feed({
    id: `${baseUrl}/feed/${type}`,
    title: page.title,
    description: page.description,
    generator: "OpenStatus - Status Page Updates",
    feedLinks: {
      rss: `${baseUrl}/feed/rss`,
      atom: `${baseUrl}/feed/atom`,
    },
    link: baseUrl,
    author: {
      name: page.title,
      email:
        page.contactUrl?.startsWith("mailto:") && page.contactUrl !== null
          ? page.contactUrl.slice(7)
          : undefined,
      link: page.homepageUrl || baseUrl,
    },
    copyright: `Copyright ${lastUpdated.getUTCFullYear().toString()} openstatus.dev`,
    language: "en-US",
    updated: lastUpdated,
    ttl: 60,
  });

  for (const maintenance of page.maintenances ?? []) {
    const maintenanceUrl = `${baseUrl}/events/maintenance/${maintenance.id}`;
    const updates = [...(maintenance.maintenanceUpdates ?? [])].sort(
      (a, b) => b.date.getTime() - a.date.getTime() || b.id - a.id,
    );
    const description = updates.length
      ? updates
          .map((update) => `${update.date.toISOString()}: ${update.message}`)
          .join("\n\n")
      : maintenance.message;
    feed.addItem({
      id: maintenanceUrl,
      title: `${statusLabel("maintenance")} - ${maintenance.title}`,
      link: maintenanceUrl,
      description,
      date: maintenance.updatedAt ?? maintenance.createdAt ?? lastUpdated,
    });
  }

  for (const statusReport of page.statusReports ?? []) {
    const statusReportUrl = `${baseUrl}/events/report/${statusReport.id}`;
    const status = statusLabel(statusReport.status);
    const statusReportUpdates = (statusReport.statusReportUpdates ?? [])
      .map((update) => {
        const updateStatus = statusLabel(update.status);
        return `${updateStatus}: ${update.message}.`;
      })
      .join("\n\n");

    feed.addItem({
      id: statusReportUrl,
      title: `${status} - ${statusReport.title}`,
      link: statusReportUrl,
      description: statusReportUpdates,
      date: statusReport.updatedAt ?? statusReport.createdAt ?? lastUpdated,
    });
  }

  feed.items.sort((a, b) => a.date.getTime() - b.date.getTime());

  return type === "atom" ? feed.atom1() : feed.rss2();
}

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ path?: string[] }> },
) {
  try {
    const { path = [] } = await props.params;
    const type = path.at(-1);
    if (!isFeedType(type)) return textResponse("Not Found", 404);

    const prefixSegments = path.slice(0, -1);
    const syntheticPathname =
      prefixSegments.length > 0 ? `/${prefixSegments.join("/")}` : "/";

    const url = new URL(request.url);
    const host = stripHostPort(request.headers.get("x-forwarded-host"));
    const urlHost = stripHostPort(url.host) ?? url.host;
    const route = resolveRoute({
      host,
      urlHost: host ?? urlHost,
      pathname: syntheticPathname,
    });
    if (!route) return textResponse("Not Found", 404);

    const queryClient = getQueryClient();
    const gatePage = await queryClient.fetchQuery(
      trpc.statusPage.getGate.queryOptions({ slug: route.prefix }),
    );
    if (!gatePage) return textResponse("Not Found", 404);

    const cookieStore = await cookies();
    const headerStore = await headers();
    const clientIp = resolveClientIp(headerStore);
    const gate = await resolveGate({
      page: gatePage,
      queryClient,
      url,
      cookieStore,
      clientIp,
    });
    if (!gate.ok) return textResponse(gate.body, gate.status);

    const page = await queryClient.fetchQuery(
      trpc.statusPage.get.queryOptions({
        slug: gatePage.slug,
        pw: url.searchParams.get("pw"),
      }),
    );
    if (!page) return textResponse("Not Found", 404);

    const lastUpdated = resolveLastUpdated(page);
    const baseUrl = getBaseUrl({
      slug: page.slug,
      customDomain: page.customDomain ?? undefined,
    });

    const body =
      type === "json"
        ? renderJsonFeed(page, lastUpdated)
        : renderXmlFeed(page, type, baseUrl, lastUpdated);

    const etag = computeETag(body);
    const responseHeaders = {
      "Content-Type":
        type === "json"
          ? "application/json; charset=utf-8"
          : "application/xml; charset=utf-8",
      "Cache-Control": feedCacheControl(gatePage.accessType),
      ETag: etag,
    };

    if (isNotModified(request, etag)) {
      return new NextResponse(null, { status: 304, headers: responseHeaders });
    }
    return new NextResponse(body, { status: 200, headers: responseHeaders });
  } catch (error) {
    console.error("Error generating feed:", error);
    return textResponse("Internal Server Error", 500);
  }
}
