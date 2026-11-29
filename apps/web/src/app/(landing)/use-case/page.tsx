import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import { ContentList } from "../../../components/content/listing/list";
import { sections } from "../../../content/sections";
import { getUseCasePages } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections["use-case"]);

export default function UseCaseListPage() {
  const allUseCases = getUseCasePages();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections["use-case"]),
    getJsonLDItemList(allUseCases, "/use-case"),
  ]);
  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">Use Cases</Text>
      <ContentList data={allUseCases} prefix="/use-case" withCategory />
    </Prose>
  );
}
