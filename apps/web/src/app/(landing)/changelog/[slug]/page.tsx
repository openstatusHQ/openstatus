import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Prose, ProseHeroImage } from "@/components/content/prose";

import { JsonLd } from "../../../../components/common/json-ld";
import { ContentMetadata } from "../../../../components/content/listing/metadata";
import { ContentPagination } from "../../../../components/content/listing/pagination";
import { CustomMDX } from "../../../../content/mdx";
import { sections } from "../../../../content/sections";
import { getChangelogPosts } from "../../../../content/utils";
import { getPageMetadata } from "../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBlogPosting,
  getJsonLDFAQPage,
  getJsonLDHowTo,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
  getJsonLDWebPage,
} from "../../../../lib/metadata/structured-data";

export const dynamicParams = false;

export async function generateStaticParams() {
  const posts = getChangelogPosts();

  return posts.map((post) => ({
    slug: post.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata | undefined> {
  const { slug } = await params;
  const post = getChangelogPosts().find((post) => post.slug === slug);
  if (!post) {
    return;
  }

  const metadata = getPageMetadata(post, "changelog");

  return metadata;
}

export default async function Changelog({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const posts = getChangelogPosts().sort(
    (a, b) =>
      b.metadata.publishedAt.getTime() - a.metadata.publishedAt.getTime(),
  );
  const postIndex = posts.findIndex((post) => post.slug === slug);
  const post = posts[postIndex];
  const previousPost = posts[postIndex - 1];
  const nextPost = posts[postIndex + 1];

  if (!post) {
    notFound();
  }

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDWebPage(post),
    getJsonLDBlogPosting(post, "changelog"),
    getJsonLDSectionBreadcrumb(sections.changelog, {
      label: post.metadata.title,
      path: post.href,
    }),
    getJsonLDHowTo(post),
    getJsonLDFAQPage(post),
  ]);

  return (
    <Prose>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{post.metadata.hero ?? post.metadata.title}</Text>
      <ContentMetadata data={post} />
      {post.metadata.image ? (
        <ProseHeroImage src={post.metadata.image} alt={post.metadata.title} />
      ) : null}
      <CustomMDX source={post.content} />
      <ContentPagination prev={previousPost} next={nextPost} />
    </Prose>
  );
}
