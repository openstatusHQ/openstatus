import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { Suspense } from "react";

import { JsonLd } from "@/components/common/json-ld";
import {
  ToolPage,
  ToolPageLead,
  ToolNote,
} from "@/components/content/tool/page";
import { CustomMDX } from "@/content/mdx";
import { getToolsPage } from "@/content/utils";
import { BASE_URL, getPageMetadata } from "@/lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDFAQPage,
  getJsonLDWebPage,
} from "@/lib/metadata/structured-data";

import { CdnCheckerProvider, CdnForm } from "./client";
import { MonitorCta } from "./components/monitor-cta";
import { CacheStatusLegend, ResultsTable } from "./components/results-table";
import { SummaryCard } from "./components/summary-card";

export function generateMetadata(): Metadata {
  const page = getToolsPage("cdn-checker");
  return getPageMetadata(page, "play");
}

export default function Page() {
  const page = getToolsPage("cdn-checker");

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDWebPage(page),
    getJsonLDBreadcrumbList([
      { name: "Home", url: BASE_URL },
      { name: "Playground", url: `${BASE_URL}/play` },
      { name: page.metadata.title, url: `${BASE_URL}/play/cdn-checker` },
    ]),
    getJsonLDFAQPage(page),
  ]);

  return (
    <ToolPage>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
      <ToolPageLead>{page.metadata.description}</ToolPageLead>
      <Suspense>
        <CdnCheckerProvider>
          <CdnForm />
          <CacheStatusLegend />
          <SummaryCard />
          <ResultsTable />
          <MonitorCta />
        </CdnCheckerProvider>
      </Suspense>
      <ToolNote>Checks run live — results are not stored.</ToolNote>
      <CustomMDX source={page.content} />
    </ToolPage>
  );
}
