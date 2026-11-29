import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { ToolPage } from "@/components/content/tool/page";

import {
  ContentBoxDescription,
  ContentBoxLink,
  ContentBoxTitle,
  ContentBoxUrl,
} from "../../../components/content/listing/box";
import { components } from "../../../content/mdx";
import { playTools } from "../../../content/play-tools";
import { sections } from "../../../content/sections";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";

export const metadata: Metadata = getListingMetadata(sections.play);

export default function Page() {
  return (
    <ToolPage>
      <Text as="h1">{sections.play.label}</Text>
      <components.Grid cols={2}>
        {playTools.map((tool) => (
          <ContentBoxLink key={tool.href} href={tool.href}>
            <ContentBoxTitle>{tool.label}</ContentBoxTitle>
            <ContentBoxDescription>{tool.description}</ContentBoxDescription>
            <ContentBoxUrl url={tool.href} />
          </ContentBoxLink>
        ))}
      </components.Grid>
    </ToolPage>
  );
}
