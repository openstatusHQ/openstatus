import { Badge } from "@openstatus/ui/components/ui/badge";

import { FormCardGroup } from "@/components/content/form/card";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormWebhookEndpoints } from "@/components/forms/settings/form-webhook-endpoints";

export function Client() {
  return (
    <SectionGroup>
      <Section id="webhooks">
        <SectionHeader>
          <SectionTitle>
            Webhooks <Badge variant="secondary">Beta</Badge>
          </SectionTitle>
          <SectionDescription>
            Get a signed POST request when a status report, incident, monitor or
            another resource is created, updated or deleted.
          </SectionDescription>
        </SectionHeader>
        <FormCardGroup>
          <FormWebhookEndpoints />
        </FormCardGroup>
      </Section>
    </SectionGroup>
  );
}
