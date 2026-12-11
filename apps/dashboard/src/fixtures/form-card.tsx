import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";

import {
  FormCard,
  FormCardContent,
  FormCardContentUpgrade,
  FormCardDescription,
  FormCardEmpty,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardGroup,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";

export function FormCardFixture() {
  return (
    <FormCardGroup>
      <FormCard>
        <FormCardHeader>
          <FormCardTitle>General</FormCardTitle>
          <FormCardDescription>
            The name and the URL of the monitor.
          </FormCardDescription>
        </FormCardHeader>
        <FormCardContent grid="2">
          <Input defaultValue="API" aria-label="Name" />
          <Input defaultValue="https://api.openstatus.dev" aria-label="URL" />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormCardHeader nested>
            <FormCardTitle>Headers</FormCardTitle>
            <FormCardDescription>A nested heading.</FormCardDescription>
          </FormCardHeader>
          <Text size="sm" tone="muted">
            No headers
          </Text>
        </FormCardContent>
        <FormCardFooter>
          <FormCardFooterInfo>
            Changes apply to the next run.
          </FormCardFooterInfo>
          <Button size="sm">Submit</Button>
        </FormCardFooter>
      </FormCard>
      <FormCard variant="info">
        <FormCardUpgrade />
        <FormCardHeader>
          <FormCardTitle>Private locations</FormCardTitle>
          <FormCardDescription>Available on a paid plan.</FormCardDescription>
        </FormCardHeader>
        <FormCardContent>
          <Input defaultValue="Frankfurt office" aria-label="Location" />
        </FormCardContent>
        <FormCardFooter variant="info">
          <FormCardFooterInfo>Upgrade to add a location.</FormCardFooterInfo>
          <Button size="sm">Upgrade</Button>
        </FormCardFooter>
      </FormCard>
      <FormCard>
        <FormCardHeader>
          <FormCardTitle>Add-ons</FormCardTitle>
          <FormCardDescription>One content is locked.</FormCardDescription>
        </FormCardHeader>
        <FormCardContent last>
          <FormCardContentUpgrade />
          <Input defaultValue="status.acme.com" aria-label="Domain" />
        </FormCardContent>
      </FormCard>
      <FormCard>
        <FormCardEmpty />
        <FormCardHeader>
          <FormCardTitle>Empty</FormCardTitle>
          <FormCardDescription>
            The overlay fades the whole card.
          </FormCardDescription>
        </FormCardHeader>
      </FormCard>
      <FormCard variant="destructive">
        <FormCardHeader>
          <FormCardTitle>Danger zone</FormCardTitle>
          <FormCardDescription>
            This action cannot be undone.
          </FormCardDescription>
        </FormCardHeader>
        <FormCardFooter variant="destructive" justify="start">
          <Button size="sm" variant="destructive">
            Delete
          </Button>
        </FormCardFooter>
      </FormCard>
    </FormCardGroup>
  );
}
