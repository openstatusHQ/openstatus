import { Text } from "@openstatus/ui/components/custom/text";
import type { Metadata } from "next";

import { Prose } from "@/components/content/prose";

import {
  ContentBoxDescription,
  ContentBoxLink,
  ContentBoxTitle,
  ContentBoxUrl,
} from "../../../components/content/listing/box";
import { components } from "../../../content/mdx";
import { getOssFriends } from "../../../content/oss-friends";
import { sections } from "../../../content/sections";
import { getListingMetadata } from "../../../lib/metadata/shared-metadata";

export const metadata: Metadata = getListingMetadata(sections["oss-friends"]);

export default async function Page() {
  const openSourceFriends = await getOssFriends();
  return (
    <Prose>
      <Text as="h1">{sections["oss-friends"].label}</Text>
      <components.Grid cols={2}>
        {openSourceFriends.map((friend) => (
          <ContentBoxLink key={friend.href} href={friend.href}>
            <ContentBoxTitle>{friend.name}</ContentBoxTitle>
            <ContentBoxDescription>{friend.description}</ContentBoxDescription>
            <ContentBoxUrl url={friend.href} />
          </ContentBoxLink>
        ))}
      </components.Grid>
    </Prose>
  );
}
