import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { ToolPage, ToolPageLead } from "@/components/content/tool/page";

import { JsonLd } from "../../../../components/common/json-ld";
import { CustomMDX } from "../../../../content/mdx";
import { getToolsPage } from "../../../../content/utils";
import { getHealthReportById } from "../../../../lib/mcp/health-check";
import {
  BASE_URL,
  getPageMetadata,
} from "../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDFAQPage,
  getJsonLDHowTo,
  getJsonLDWebPage,
} from "../../../../lib/metadata/structured-data";
import {
  AuthChallengeCallout,
  DetailsButtonLink,
  Form,
  McpHealthProvider,
  ResultTable,
  ToolsTable,
  VerdictBar,
} from "./client";
import { searchParamsCache } from "./search-params";

export function generateMetadata(): Metadata {
  const page = getToolsPage("mcp-health");
  return getPageMetadata(page, "play");
}

export default async function Page(props: {
  searchParams: Promise<{ id?: string }>;
}) {
  const page = getToolsPage("mcp-health");

  const searchParams = await props.searchParams;
  const { id } = searchParamsCache.parse(searchParams);

  const sharedReport = id ? await getHealthReportById(id) : null;

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDWebPage(page),
    getJsonLDBreadcrumbList([
      { name: "Home", url: BASE_URL },
      { name: "Playground", url: `${BASE_URL}/play` },
      { name: page.metadata.title, url: `${BASE_URL}/play/mcp-health` },
    ]),
    getJsonLDFAQPage(page),
    getJsonLDHowTo(page),
  ]);

  return (
    <ToolPage>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
      <ToolPageLead>{page.metadata.description}</ToolPageLead>
      <McpHealthProvider defaultReport={sharedReport}>
        <Form defaultUrl={sharedReport?.url ?? ""} />
        <VerdictBar />
        <ResultTable />
        <AuthChallengeCallout />
        <ToolsTable />
        <Stack direction="row" gap="2" fill>
          <DetailsButtonLink />
        </Stack>
      </McpHealthProvider>
      <CustomMDX source={page.content} />
    </ToolPage>
  );
}
