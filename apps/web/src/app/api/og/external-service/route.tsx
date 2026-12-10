import { readFile } from "node:fs/promises";

import { cachedExternalServices } from "@openstatus/api/src/external-service-cache";
import { ImageResponse } from "next/og";

import { getComponentFullName, isStale } from "@/app/(landing)/status/utils";
import { isNotFound } from "@/lib/trpc/error";
import { getQueryClient, trpc } from "@/lib/trpc/server";
import { cn } from "@/lib/utils";

// nodejs (not edge): this route pulls in the tRPC router, which pushes the
// bundle past the 2 MB edge limit. Node has no such cap.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Inlined (not imported from ../utils) so this node route never evaluates the
// module-level font `fetch()` calls in ../utils, which reject at import time on
// node and crash the build with an unhandled rejection.
const SIZE = { width: 1200, height: 630 };

const FOOTER = "openstatus.dev/status";
const INDEX_TITLE = "External Status";
const INDEX_DESCRIPTION =
  "Check if your external providers are working properly";

// Mirrors getPillStyle in components/content/external-service-pill so the OG label
// matches the on-page pill.
function getStatus(args: { indicator: string; status: string }): {
  label: string;
  bg: string;
  text: string;
} {
  if (args.status === "under_maintenance") {
    return {
      label: "Maintenance",
      bg: "bg-blue-500/90 border-blue-500",
      text: "text-blue-500",
    };
  }
  switch (args.indicator) {
    case "none":
      return {
        label: "Operational",
        bg: "bg-green-500/90 border-green-500",
        text: "text-green-500",
      };
    case "minor":
      return {
        label: "Minor Issue",
        bg: "bg-amber-500/90 border-amber-500",
        text: "text-amber-500",
      };
    case "major":
      return {
        label: "Partial Outage",
        bg: "bg-orange-500/90 border-orange-500",
        text: "text-orange-500",
      };
    case "critical":
      return {
        label: "Major Outage",
        bg: "bg-rose-500/90 border-rose-500",
        text: "text-rose-500",
      };
    default:
      return {
        label: "Unknown",
        bg: "bg-gray-500/90 border-gray-500",
        text: "text-gray-500",
      };
  }
}

const UNKNOWN = {
  label: "Unknown",
  bg: "bg-gray-500/90 border-gray-500",
  text: "text-gray-500",
};

export async function GET(req: Request) {
  const [fontMonoRegular, fontMonoMedium, fontMonoBold, logoSvg] =
    await Promise.all([
      readFile(
        new URL(
          "../../../../public/fonts/RobotoMono-Regular.ttf",
          import.meta.url,
        ),
      ),
      readFile(
        new URL(
          "../../../../public/fonts/RobotoMono-Medium.ttf",
          import.meta.url,
        ),
      ),
      readFile(
        new URL(
          "../../../../public/fonts/RobotoMono-Bold.ttf",
          import.meta.url,
        ),
      ),
      readFile(
        new URL(
          "../../../../../public/assets/logos/OpenStatus-Logo.svg",
          import.meta.url,
        ),
        "utf-8",
      ),
    ]);
  const logoSrc = `data:image/svg+xml;base64,${btoa(logoSvg)}`;

  const { searchParams } = new URL(req.url);
  const slug = searchParams.get("slug") || undefined;
  const componentParam = searchParams.get("component") || undefined;

  let category: string;
  let categoryDot: string | undefined;
  let title: string;
  let description: string;
  let footer: string;
  let isDetail = false;

  const queryClient = getQueryClient();
  const componentResult =
    slug && componentParam
      ? await queryClient.fetchQuery(
          trpc.externalService.component.queryOptions({
            serviceSlug: slug,
            componentSlug: componentParam,
            days: 1,
          }),
        )
      : null;

  if (componentResult?.service && componentResult.component) {
    const { service, component } = componentResult;
    isDetail = true;
    const fullName = getComponentFullName(service.name, component.name);
    const content = component.stale
      ? UNKNOWN
      : getStatus({ indicator: component.indicator, status: component.status });
    category = content.label;
    categoryDot = content.bg;
    title = component.escalated
      ? `Users reporting issues with ${fullName}`
      : `Is ${fullName} down?`;
    description = "";
    footer = `${FOOTER}/${service.slug}/${component.slug}`;
  } else {
    const detail = slug
      ? await queryClient
          .fetchQuery(
            trpc.externalService.detail.queryOptions({ slug, days: 1 }),
          )
          .catch((err: unknown) => {
            if (isNotFound(err)) return null;
            throw err;
          })
      : null;

    if (!detail) {
      const services = await cachedExternalServices();
      category = "external status";
      title = INDEX_TITLE;
      description = `${services.length} providers monitored. ${INDEX_DESCRIPTION}`;
      footer = FOOTER;
    } else {
      isDetail = true;
      const { service, effective, latest } = detail;
      const lastFetchedAt = latest?.lastFetchedAt ?? 0;
      const stale = lastFetchedAt === 0 || isStale(lastFetchedAt);
      const content = stale
        ? UNKNOWN
        : getStatus({
            indicator: effective.indicator,
            status: effective.status,
          });

      category = content.label;
      categoryDot = content.bg;
      title = effective.escalated
        ? `Users reporting issues with ${service.name}`
        : `Is ${service.name} down?`;
      description = "";
      footer = `${FOOTER}/${service.slug}`;
    }
  }

  return new ImageResponse(
    <div tw="relative flex flex-col items-start justify-start w-full h-full bg-gray-100">
      <div
        tw="flex flex-col h-full p-8 w-full"
        style={{ fontFamily: "Font Mono" }}
      >
        <div tw="flex flex-col justify-end flex-1 mb-8">
          <div tw="flex flex-row items-center text-2xl text-slate-700">
            [
            {categoryDot ? (
              <div tw={cn("mr-2 h-5 w-5 rounded-full", categoryDot)} />
            ) : null}
            <p>{category}</p>]
            {isDetail
              ? ` | ${new Date().toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZoneName: "short",
                  timeZone: "UTC",
                })}`
              : ""}
          </div>
          <h1
            tw="text-6xl text-black text-left font-medium"
            style={{ lineClamp: 2, display: "block" }}
          >
            {title}
          </h1>
          {description ? (
            <p
              tw="text-4xl text-slate-700 text-left"
              style={{ lineClamp: 2, display: "block" }}
            >
              {description}
            </p>
          ) : null}
        </div>
        <div tw="flex flex-row items-center text-slate-500">
          <img
            src={logoSrc}
            width={24}
            height={24}
            alt="OpenStatus"
            style={{ marginRight: 8 }}
          />
          <p tw="font-medium text-xl text-left">{footer}</p>
        </div>
      </div>
    </div>,
    {
      ...SIZE,
      fonts: [
        {
          name: "Font Mono",
          data: fontMonoRegular,
          style: "normal",
          weight: 400,
        },
        {
          name: "Font Mono",
          data: fontMonoMedium,
          style: "normal",
          weight: 500,
        },
        {
          name: "Font Mono",
          data: fontMonoBold,
          style: "normal",
          weight: 700,
        },
      ],
    },
  );
}
