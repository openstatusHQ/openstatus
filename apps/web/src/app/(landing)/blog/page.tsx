import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import Link from "next/link";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import { ContentCategory } from "../../../components/content/listing/category";
import { ContentList } from "../../../components/content/listing/list";
import { sections } from "../../../content/sections";
import { getBlogPosts } from "../../../content/utils";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../lib/metadata/structured-data";

export const metadata: Metadata = getListingMetadata(sections.blog);

export default function BlogListPage() {
  const allBlogs = getBlogPosts();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.blog),
    getJsonLDItemList(allBlogs, "/blog"),
  ]);
  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">Blog</Text>
      <ContentCategory data={allBlogs} prefix="/blog" />
      <Text as="p">
        Get the{" "}
        <Link href="https://www.openstatus.dev/blog/feed.xml" target="_blank">
          RSS feed
        </Link>
      </Text>
      <ContentList data={allBlogs} prefix="/blog" withCategory />
    </Prose>
  );
}
