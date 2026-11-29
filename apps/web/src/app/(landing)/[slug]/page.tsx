import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../components/common/json-ld";
import { CustomMDX } from "../../../content/mdx";
import { getMainPages } from "../../../content/utils";
import { getPageMetadata } from "../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDFAQPage,
  getJsonLDHowTo,
  getJsonLDOrganization,
  getJsonLDProduct,
  getJsonLDSoftwareApplication,
  getJsonLDWebPage,
} from "../../../lib/metadata/structured-data";

export const dynamicParams = false;
// Demos derive "today" from `new Date()`; re-render so their dates keep moving.
export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata | undefined> {
  const { slug } = await params;
  const page = getMainPages().find((page) => page.slug === slug);
  if (!page) {
    return;
  }

  const metadata = getPageMetadata(page);

  return metadata;
}

export async function generateStaticParams() {
  const pages = getMainPages();

  return pages.map((page) => ({
    slug: page.slug,
  }));
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getMainPages().find((page) => page.slug === slug);

  if (!page) {
    notFound();
  }

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDSoftwareApplication(),
    getJsonLDProduct(),
    getJsonLDWebPage(page),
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
