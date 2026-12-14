import { Text } from "@openstatus/ui/components/custom/text";

import {
  EventList,
  EventRow,
  EventRowContent,
  EventRowDate,
  EventRowDetail,
  EventRowDuration,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";

const DIED_AT = new Date("2026-11-05T12:00:00.000Z");

/** The failed-deliveries list: a detail line wraps a long error under the row. */
export function EventListFixture() {
  return (
    <EventList>
      <EventRow>
        <EventRowDate date={DIED_AT} />
        <EventRowStatus>
          <Text>Webhook</Text>
        </EventRowStatus>
        <EventRowContent>
          <EventRowTitle>hooks.example.com</EventRowTitle>
        </EventRowContent>
        <EventRowDuration>12 attempts</EventRowDuration>
        <EventRowDetail>
          webhook: HTTP 503 — the endpoint kept answering service unavailable
          until the six-hour deadline passed, so the delivery was given up.
        </EventRowDetail>
      </EventRow>
      <EventRow>
        <EventRowDate date={DIED_AT} />
        <EventRowStatus>
          <Text>All channels</Text>
        </EventRowStatus>
        <EventRowContent>
          <EventRowTitle empty="Remaining subscribers">{""}</EventRowTitle>
        </EventRowContent>
        <EventRowDuration>1 attempt</EventRowDuration>
        <EventRowDetail>SQLITE_BUSY</EventRowDetail>
      </EventRow>
    </EventList>
  );
}
