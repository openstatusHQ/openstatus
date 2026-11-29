import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../../components/common/json-ld";
import { CustomMDX } from "../../../../content/mdx";
import { sections } from "../../../../content/sections";
import { getToolingPages } from "../../../../content/utils";
import { getPageMetadata } from "../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDFAQPage,
  getJsonLDHowTo,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
  getJsonLDWebPage,
} from "../../../../lib/metadata/structured-data";

export const dynamicParams = false;

export async function generateStaticParams() {
  const pages = getToolingPages();

  return pages.map((page) => ({
    slug: page.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata | undefined> {
  const { slug } = await params;
  const page = getToolingPages().find((page) => page.slug === slug);
  if (!page) {
    return;
  }

  const metadata = getPageMetadata(page, "tooling");

  return metadata;
}

export default async function ToolingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getToolingPages().find((page) => page.slug === slug);

  if (!page) {
    notFound();
  }

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDWebPage(page),
    getJsonLDSectionBreadcrumb(sections.tooling, {
      label: page.metadata.title,
      path: page.href,
    }),
    getJsonLDHowTo(page),
    getJsonLDFAQPage(page),
  ]);

  return (
    <Prose>
      <JsonLd graph={jsonLDGraph} />
      <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
      <Text as="p" size="lg">
        {page.metadata.description}
      </Text>
      <CustomMDX source={page.content} />
    </Prose>
  );
}
