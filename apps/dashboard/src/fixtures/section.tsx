import { Button } from "@openstatus/ui/components/ui/button";

import { Note } from "@/components/common/note/note";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionGroupHeader,
  SectionGroupTitle,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";

export function SectionFixture() {
  return (
    <SectionGroup>
      <SectionGroupHeader>
        <SectionGroupTitle>Monitors</SectionGroupTitle>
        <SectionDescription>
          The group header opens a page that has no tabs.
        </SectionDescription>
      </SectionGroupHeader>
      <Section>
        <SectionHeader>
          <SectionTitle>Response time</SectionTitle>
          <SectionDescription>
            The section header sits above its content.
          </SectionDescription>
        </SectionHeader>
        <Note>Section content</Note>
      </Section>
      <Section>
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>Regions</SectionTitle>
            <SectionDescription truncate>
              The header row puts actions at the end on wide screens.
            </SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            <Button size="sm" variant="outline">
              Add region
            </Button>
          </SectionHeaderActions>
        </SectionHeaderRow>
        <Note>Section content</Note>
      </Section>
    </SectionGroup>
  );
}
