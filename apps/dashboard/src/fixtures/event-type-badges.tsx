import { Stack } from "@openstatus/ui/components/custom/stack";
import { subscribableEventTypes } from "@openstatus/webhook";

import { EventTypeBadges } from "@/components/common/badge/event-type-badges";

const TYPES = [
  "status_report.created",
  "status_report.updated",
  "status_report.deleted",
  "maintenance.created",
  "incident.created",
  "monitor.updated",
];

export function EventTypeBadgesFixture() {
  return (
    <Stack gap="3">
      <EventTypeBadges types={TYPES.slice(0, 1)} />
      <EventTypeBadges types={TYPES} />
      <EventTypeBadges types={TYPES} max={Number.POSITIVE_INFINITY} />
      <EventTypeBadges types={subscribableEventTypes} />
    </Stack>
  );
}
