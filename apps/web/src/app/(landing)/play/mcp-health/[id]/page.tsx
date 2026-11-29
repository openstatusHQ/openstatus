import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ToolPage, ToolPageLead } from "@/components/content/tool/page";

import { JsonLd } from "../../../../../components/common/json-ld";
import { CustomMDX } from "../../../../../content/mdx";
import { getToolsPage } from "../../../../../content/utils";
import { getHealthReportById } from "../../../../../lib/mcp/health-check";
import {
  BASE_URL,
  getPageMetadata,
} from "../../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDWebPage,
} from "../../../../../lib/metadata/structured-data";
import { VERDICT_LABEL, formatTimestamp } from "../utils";
import { Table } from "./client";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata | undefined> {
  const { id } = await params;
  const page = getToolsPage("mcp-health-slug");

  // No markdown twin: the `.md` of this URL resolves to the tool's template
  // page, not to this result, so the alternate is dropped on purpose.
  const metadata = {
    ...getPageMetadata(page, "play"),
    alternates: { canonical: `${BASE_URL}/play/mcp-health/${id}` },
  };

  const data = await getHealthReportById(id);
  if (!data) return metadata;

  const TITLE = data.url;
  const server = data.initialize.serverInfo
    ? `${data.initialize.serverInfo.name}@${data.initialize.serverInfo.version}`
    : "unknown";
  const DESCRIPTION = `${formatTimestamp(new Date(data.timestamp))} | Verdict: ${
    VERDICT_LABEL[data.verdict]
  } | Server: ${server}`;

  return {
    ...metadata,
    twitter: {
      ...metadata.twitter,
      images: [
        `/api/og?title=${encodeURIComponent(
          TITLE,
        )}&description=${encodeURIComponent(DESCRIPTION)}&category=mcp-health`,
      ],
    },
    openGraph: {
      ...metadata.openGraph,
      images: [
        `/api/og?title=${encodeURIComponent(
          TITLE,
        )}&description=${encodeURIComponent(DESCRIPTION)}&category=mcp-health`,
      ],
    },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const page = getToolsPage("mcp-health-slug");

  const data = await getHealthReportById(id);
  if (!data) redirect("/play/mcp-health");

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDWebPage(page),
    getJsonLDBreadcrumbList([
      { name: "Home", url: BASE_URL },
      { name: "Playground", url: `${BASE_URL}/play` },
      { name: "MCP Server Health Check", url: `${BASE_URL}/play/mcp-health` },
      { name: data.url, url: `${BASE_URL}/play/mcp-health/${id}` },
    ]),
  ]);

  return (
    <ToolPage>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{data.url}</Text>
      <ToolPageLead>{formatTimestamp(new Date(data.timestamp))}</ToolPageLead>
      <Table data={data} />
      <CustomMDX source={page.content} />
    </ToolPage>
  );
}
