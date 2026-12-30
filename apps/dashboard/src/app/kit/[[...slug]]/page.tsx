import { Stack } from "@openstatus/ui/components/custom/stack";
import { notFound } from "next/navigation";

import { Link } from "@/components/common/link/link";
import { DismissedNotesProvider } from "@/components/common/note/dismissible";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { fixtures } from "@/fixtures";
import { getDismissedNotes } from "@/lib/dismissed-notes";

export default async function Page({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();

  const { slug } = await params;
  const name = slug?.[0];

  if (!name) {
    return (
      <SectionGroup>
        <Section>
          <SectionHeader>
            <SectionTitle>Kit fixtures</SectionTitle>
            <SectionDescription>
              Every kit part, rendered with fixed data.
            </SectionDescription>
          </SectionHeader>
          <Stack gap="2">
            {Object.keys(fixtures).map((fixture) => (
              <Link key={fixture} href={`/kit/${fixture}`}>
                {fixture}
              </Link>
            ))}
          </Stack>
        </Section>
      </SectionGroup>
    );
  }

  const Fixture = fixtures[name];
  if (!Fixture) notFound();

  return (
    <DismissedNotesProvider dismissed={await getDismissedNotes()}>
      <SectionGroup data-fixture={name}>
        <Fixture />
      </SectionGroup>
    </DismissedNotesProvider>
  );
}
