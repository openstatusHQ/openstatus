import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ToolPage, ToolPageLead } from "@/components/content/tool/page";

import { JsonLd } from "../../../../../components/common/json-ld";
import { CustomMDX } from "../../../../../content/mdx";
import { getToolsPage } from "../../../../../content/utils";
import { mockCheckAllRegions } from "../../../../../lib/checker/mock";
import {
  getCheckerDataById,
  latencyFormatter,
  regionFormatter,
} from "../../../../../lib/checker/utils";
import {
  BASE_URL,
  getPageMetadata,
} from "../../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDWebPage,
} from "../../../../../lib/metadata/structured-data";
import { Results } from "./client";

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata | undefined> {
  const { slug } = await params;
  const page = getToolsPage("checker-slug");

  // No markdown twin: the `.md` of this URL resolves to the tool's template
  // page, not to this result, so the alternate is dropped on purpose.
  const metadata = {
    ...getPageMetadata(page, "play"),
    alternates: { canonical: `${BASE_URL}/play/checker/${slug}` },
  };

  const data =
    process.env.NODE_ENV === "development"
      ? await mockCheckAllRegions()
      : await getCheckerDataById(slug);

  if (!data) return metadata;

  const regions = [...data.checks].sort((a, b) => a.latency - b.latency);
  const fastestRegion = regions[0];
  const slowestRegion = regions[regions.length - 1];

  const TITLE = data.url;
  // `checks` is empty when every region failed (only the base hash is stored).
  const DESCRIPTION =
    fastestRegion && slowestRegion
      ? `${formatDate(
          new Date(data.timestamp),
        )} | Fastest: ${regionFormatter(fastestRegion.region)} (${latencyFormatter(
          fastestRegion.latency,
        )}) | Slowest: ${regionFormatter(slowestRegion.region)} (${latencyFormatter(
          slowestRegion.latency,
        )})`
      : `${formatDate(new Date(data.timestamp))} | No successful checks`;

  return {
    ...metadata,
    twitter: {
      ...metadata.twitter,
      images: [
        `/api/og?title=${encodeURIComponent(
          TITLE,
        )}&description=${encodeURIComponent(DESCRIPTION)}&category=checker`,
      ],
    },
    openGraph: {
      ...metadata.openGraph,
      images: [
        `/api/og?title=${encodeURIComponent(
          TITLE,
        )}&description=${encodeURIComponent(DESCRIPTION)}&category=checker`,
      ],
    },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getToolsPage("checker-slug");

  const data =
    process.env.NODE_ENV === "development"
      ? await mockCheckAllRegions()
      : await getCheckerDataById(slug);

  if (!data) redirect("/play/checker");

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDWebPage(page),
    getJsonLDBreadcrumbList([
      { name: "Home", url: BASE_URL },
      { name: "Playground", url: `${BASE_URL}/play` },
      { name: "Speed Checker", url: `${BASE_URL}/play/checker` },
      { name: data.url, url: `${BASE_URL}/play/checker/${slug}` },
    ]),
  ]);

  return (
    <ToolPage>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{data.url}</Text>
      <ToolPageLead>{formatDate(new Date(data.timestamp))}</ToolPageLead>
      <Results data={data} />
      <CustomMDX source={page.content} />
    </ToolPage>
  );
}
