import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { ToolPage, ToolPageLead } from "@/components/content/tool/page";

import { JsonLd } from "../../../../components/common/json-ld";
import { CustomMDX } from "../../../../content/mdx";
import { getToolsPage } from "../../../../content/utils";
import {
  BASE_URL,
  getPageMetadata,
} from "../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDFAQPage,
  getJsonLDWebPage,
} from "../../../../lib/metadata/structured-data";
import { SeverityMatrixBuilder } from "./client";

export function generateMetadata(): Metadata {
  const page = getToolsPage("severity-matrix");
  return getPageMetadata(page, "play");
}

export default function Page() {
  const page = getToolsPage("severity-matrix");

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDWebPage(page),
    getJsonLDBreadcrumbList([
      { name: "Home", url: BASE_URL },
      { name: "Playground", url: `${BASE_URL}/play` },
      { name: page.metadata.title, url: `${BASE_URL}/play/severity-matrix` },
    ]),
    getJsonLDFAQPage(page),
  ]);

  return (
    <ToolPage stacked>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
      <ToolPageLead>{page.metadata.description}</ToolPageLead>
      <SeverityMatrixBuilder />
      <CustomMDX source={page.content} />
    </ToolPage>
  );
}
