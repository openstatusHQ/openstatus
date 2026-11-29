import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContentLogo } from "@/components/content/listing/box-image";
import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../../../components/common/json-ld";
import { CustomMDX } from "../../../../content/mdx";
import { sections } from "../../../../content/sections";
import { getCustomerPages } from "../../../../content/utils";
import { getPageMetadata } from "../../../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDFAQPage,
  getJsonLDOrganization,
  getJsonLDSectionBreadcrumb,
  getJsonLDWebPage,
} from "../../../../lib/metadata/structured-data";

export const dynamicParams = false;

export async function generateStaticParams() {
  const pages = getCustomerPages();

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
  const page = getCustomerPages().find((page) => page.slug === slug);
  if (!page) {
    return;
  }

  const metadata = getPageMetadata(page, "customers");

  return metadata;
}

export default async function CustomerPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getCustomerPages().find((page) => page.slug === slug);

  if (!page) {
    notFound();
  }

  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDWebPage(page),
    getJsonLDSectionBreadcrumb(sections.customers, {
      label: page.metadata.title,
      path: page.href,
    }),
    getJsonLDFAQPage(page),
  ]);

  return (
    <Prose>
      <JsonLd graph={jsonLDGraph} />
      {page.metadata.image ? (
        <ContentLogo src={page.metadata.image} alt={page.metadata.title} />
      ) : null}
      <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
      <CustomMDX source={page.content} />
    </Prose>
  );
}
