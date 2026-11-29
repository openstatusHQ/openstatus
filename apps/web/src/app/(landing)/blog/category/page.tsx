import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import {
  ContentBoxLink,
  ContentBoxTitle,
} from "../../../../components/content/listing/box";
import { components } from "../../../../content/mdx";
import { categoriesIndex, sections } from "../../../../content/sections";
import { getBlogPosts } from "../../../../content/utils";
import { getListingMetadata } from "../../../../lib/metadata/shared-metadata";

export const metadata: Metadata = getListingMetadata(
  categoriesIndex(sections.blog),
);

export default function BlogCategoryIndex() {
  const posts = getBlogPosts();
  const categories = [...new Set(posts.map((post) => post.metadata.category))];

  return (
    <Prose>
      <Text as="h1">Blog Categories</Text>
      <components.Grid cols={2}>
        {categories.map((category) => (
          <ContentBoxLink
            key={category}
            href={`/blog/category/${category.toLowerCase()}`}
          >
            <ContentBoxTitle capitalize>{category}</ContentBoxTitle>
          </ContentBoxLink>
        ))}
      </components.Grid>
    </Prose>
  );
}
