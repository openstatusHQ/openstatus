import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import { JsonLd } from "../../components/common/json-ld";
import { HomeAskAi } from "../../content/home-ask-ai";
import { CustomMDX } from "../../content/mdx";
import { getHomePage } from "../../content/utils";
import { getHomeMetadata } from "../../lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDFAQPage,
  getJsonLDHowTo,
  getJsonLDOrganization,
  getJsonLDProduct,
  getJsonLDSoftwareApplication,
  getJsonLDWebPage,
} from "../../lib/metadata/structured-data";

// Demos derive "today" from `new Date()`; re-render so their dates keep moving.
export const revalidate = 3600;

export function generateMetadata(): Metadata {
  return getHomeMetadata(getHomePage());
}

export default function Page() {
  const homePage = getHomePage();
  const jsonLDGraph = createJsonLDGraph([
    getJsonLDOrganization(),
    getJsonLDProduct(),
    getJsonLDSoftwareApplication(),
    getJsonLDWebPage(homePage),
    getJsonLDHowTo(homePage),
    getJsonLDFAQPage(homePage),
  ]);

  return (
    <Prose as="div">
      <JsonLd graph={jsonLDGraph} />
      <HomeAskAi title={homePage.metadata.title} />
      <Text as="h1">{homePage.metadata.hero ?? homePage.metadata.title}</Text>
      <Text as="p">{homePage.metadata.description}</Text>
      <CustomMDX source={homePage.content} />
    </Prose>
  );
}
