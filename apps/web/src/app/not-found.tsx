import { Text } from "@openstatus/ui/components/custom/text";

import { Prose } from "@/components/content/prose";

import { ContentLayout } from "../content/layout";
import { CustomMDX } from "../content/mdx";
import { getUnrelatedPage } from "../content/utils";

export default function NotFound() {
  const page = getUnrelatedPage("not-found");
  return (
    <ContentLayout>
      <Prose>
        <Text as="h1">{page.metadata.hero ?? page.metadata.title}</Text>
        <Text as="p" size="lg">
          {page.metadata.description}
        </Text>
        <CustomMDX source={page.content} />
      </Prose>
    </ContentLayout>
  );
}
