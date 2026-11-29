import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import {
  ContentBoxDescription,
  ContentBoxLink,
  ContentBoxTitle,
  ContentBoxUrl,
} from "../../../components/content/listing/box";
import { components } from "../../../content/mdx";
import { sections } from "../../../content/sections";
import { getToolingPages } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections.tooling);

export default function ToolingListPage() {
  const pages = getToolingPages();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.tooling),
    getJsonLDItemList(pages, "/tooling"),
  ]);
  return (
    <Prose>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{sections.tooling.label}</Text>
      <components.Grid cols={2}>
        {pages.map((page) => (
          <ContentBoxLink key={page.slug} href={`/tooling/${page.slug}`}>
            <ContentBoxTitle>{page.metadata.title}</ContentBoxTitle>
            <ContentBoxDescription>
              {page.metadata.description}
            </ContentBoxDescription>
            <ContentBoxUrl url="Read more" />
          </ContentBoxLink>
        ))}
      </components.Grid>
    </Prose>
  );
}
