import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../../../components/common/json-ld";
import { ContentCategory } from "../../../../../components/content/listing/category";
import { ContentList } from "../../../../../components/content/listing/list";
import { categorySection, sections } from "../../../../../content/sections";
import { getGuides } from "../../../../../content/utils";
import { getListingMetadata } from "../../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDItemList,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
} from "../../../../../lib/metadata/structured-data";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return getListingMetadata(categorySection(sections.guides, slug));
}

export const dynamicParams = false;

export async function generateStaticParams() {
  const posts = getGuides();
  const categories = [...new Set(posts.map((post) => post.metadata.category))];

  return categories.map((category) => ({
    slug: category.toLowerCase(),
  }));
}

export default async function GuideCategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const allGuides = getGuides();
  const filteredGuides = allGuides.filter(
    (post) => post.metadata.category.toLowerCase() === slug.toLowerCase(),
  );

  const category = categorySection(sections.guides, slug);
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSectionBreadcrumb(sections.guides, category),
    getJsonLDItemList(filteredGuides, "/guides"),
  ]);

  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1" transform="capitalize">
        {category.label}
      </Text>
      <ContentCategory data={allGuides} prefix="/guides" />
      <ContentList data={filteredGuides} prefix="/guides" />
    </Prose>
  );
}
