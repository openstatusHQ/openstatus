import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import { ContentCategory } from "../../../components/content/listing/category";
import { ContentList } from "../../../components/content/listing/list";
import { sections } from "../../../content/sections";
import { getGuides } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections.guides);

export default function GuidesListPage() {
  const allGuides = getGuides();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.guides),
    getJsonLDItemList(allGuides, "/guides"),
  ]);
  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">Guides</Text>
      <ContentCategory data={allGuides} prefix="/guides" />
      <ContentList data={allGuides} prefix="/guides" withCategory />
    </Prose>
  );
}
