import { ApiKey } from "@openstatus/icons";
import Link from "next/link";

import { NoteDismissible } from "@/components/common/note/dismissible";
import { NoteButton } from "@/components/common/note/note";
import { FormCardGroup } from "@/components/content/form/card";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormCardPointer } from "@/components/forms/form-card-pointer";

import { ConnectedAppsCard } from "./connected-apps-card";

export default function Page() {
  return (
    <SectionGroup>
      <Section id="integrations">
        <SectionHeader>
          <SectionTitle>Integrations</SectionTitle>
          <SectionDescription>
            Connect third-party services to your workspace.
          </SectionDescription>
        </SectionHeader>
        <NoteDismissible
          cookieKey="note_integrations_api_keys"
          until={new Date("2027-03-01")}
        >
          <ApiKey />
          Looking for your API keys? They live under Developers.
          <NoteButton variant="outline" asChild>
            <Link href="/developers/api-keys">Go to API keys</Link>
          </NoteButton>
        </NoteDismissible>
        <FormCardGroup>
          <FormCardPointer
            id="slack"
            title="Slack"
            description="The Slack agent is connected, reconnected and removed under Agents."
            href="/agents/slack#slack"
            action="Go to Slack agent"
          />
          <ConnectedAppsCard />
        </FormCardGroup>
      </Section>
    </SectionGroup>
  );
}
