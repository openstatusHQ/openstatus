import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import { StatusDot } from "@/components/common/status/dot";
import {
  EventList,
  EventRow,
  EventRowActions,
  EventRowContent,
  EventRowDate,
  EventRowDuration,
  EventRowMeta,
  EventRowMetaFolded,
  EventRowStatus,
  EventRowTag,
  EventRowTitle,
} from "@/components/content/detail/event-list";

export function EventRowFixture() {
  return (
    <Stack gap="4">
      <EventList>
        <EventRow>
          <EventRowDate date={new Date("2026-12-01T09:00:00Z")} />
          <EventRowStatus>
            <StatusDot variant="info" />
            <Text>Window</Text>
          </EventRowStatus>
          <EventRowContent>
            <EventRowTitle>Database upgrade</EventRowTitle>
            <EventRowMeta>
              <Text>
                <EventRowMetaFolded>Dashboard only</EventRowMetaFolded>
                API, Website
              </Text>
              <Text>checks paused</Text>
            </EventRowMeta>
          </EventRowContent>
          <EventRowActions>
            <EventRowTag>Dashboard only</EventRowTag>
          </EventRowActions>
          <EventRowDuration>2h</EventRowDuration>
        </EventRow>
      </EventList>
    </Stack>
  );
}
