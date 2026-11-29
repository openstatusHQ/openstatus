import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import Link from "next/link";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import { ContentCategory } from "../../../components/content/listing/category";
import { ContentList } from "../../../components/content/listing/list";
import { sections } from "../../../content/sections";
import { getChangelogPosts } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections.changelog);

export default function ChangelogListPage() {
  const allChangelogs = getChangelogPosts();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.changelog),
    getJsonLDItemList(allChangelogs, "/changelog"),
  ]);
  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">Changelog</Text>
      <ContentCategory data={allChangelogs} prefix="/changelog" />
      <Text as="p">
        Get the{" "}
        <Link
          href="https://www.openstatus.dev/changelog/feed.xml"
          target="_blank"
        >
          RSS feed
        </Link>
      </Text>
      <ContentList data={allChangelogs} prefix="/changelog" withCategory />
    </Prose>
  );
}
