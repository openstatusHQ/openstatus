import { Inbox, Warning } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";

import {
  EmptyStateActions,
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";

export function EmptyStateFixture() {
  return (
    <Stack gap="4">
      <EmptyStateContainer>
        <EmptyStateMedia>
          <Inbox />
        </EmptyStateMedia>
        <EmptyStateTitle>No incidents</EmptyStateTitle>
        <EmptyStateDescription>
          Incidents open when a monitor fails and close when it recovers.
        </EmptyStateDescription>
        <EmptyStateActions>
          <Button size="sm">Create monitor</Button>
          <Button size="sm" variant="ghost">
            Read the docs
          </Button>
        </EmptyStateActions>
      </EmptyStateContainer>
      <EmptyStateContainer>
        <EmptyStateMedia variant="warning">
          <Warning />
        </EmptyStateMedia>
        <EmptyStateTitle>No regions selected</EmptyStateTitle>
        <EmptyStateDescription mono>
          A monitor without a region never runs.
        </EmptyStateDescription>
      </EmptyStateContainer>
      <EmptyStateContainer inline>
        <EmptyStateMedia>
          <Inbox />
        </EmptyStateMedia>
        <EmptyStateTitle>No subscribers</EmptyStateTitle>
        <EmptyStateActions>
          <Button size="sm" variant="outline">
            Create subscriber
          </Button>
        </EmptyStateActions>
      </EmptyStateContainer>
      <EmptyStateContainer inline plain>
        <EmptyStateTitle>No results</EmptyStateTitle>
      </EmptyStateContainer>
    </Stack>
  );
}
