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
import { ContentBoxImage } from "../../../components/content/listing/box-image";
import { components } from "../../../content/mdx";
import { sections } from "../../../content/sections";
import { getCustomerPages } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections.customers);

export default function CustomersListPage() {
  const pages = getCustomerPages();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.customers),
    getJsonLDItemList(pages, "/customers"),
  ]);
  return (
    <Prose>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{sections.customers.label}</Text>
      <Text as="p" size="lg">
        {sections.customers.description}
      </Text>
      <components.Grid cols={2}>
        {pages.map((page) => (
          <ContentBoxLink key={page.slug} href={`/customers/${page.slug}`}>
            {page.metadata.image ? (
              <ContentBoxImage
                src={page.metadata.image}
                alt={page.metadata.title}
              />
            ) : null}
            <ContentBoxTitle>{page.metadata.title}</ContentBoxTitle>
            <ContentBoxDescription>
              {page.metadata.description}
            </ContentBoxDescription>
            <ContentBoxUrl url="Read the story" />
          </ContentBoxLink>
        ))}
      </components.Grid>
    </Prose>
  );
}
