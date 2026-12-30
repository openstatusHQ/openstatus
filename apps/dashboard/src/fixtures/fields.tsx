import { Stack } from "@openstatus/ui/components/custom/stack";

import { TextareaMono, ToggleSolid } from "@/components/content/form/fields";

export function FieldsFixture() {
  return (
    <Stack gap="3">
      <TextareaMono
        rows={3}
        aria-label="Value"
        defaultValue="Bearer example_token_51NzQx8KfXo2yWvR4mT7pL9cA3bE6dH1jU0iO5nS8gF2kZ"
      />
      <TextareaMono
        rows={3}
        aria-label="Empty value"
        placeholder="Bearer token..."
      />
      <Stack direction="row" gap="1" role="group" aria-label="Days">
        <ToggleSolid defaultPressed aria-label="Monday">
          Mo
        </ToggleSolid>
        <ToggleSolid defaultPressed aria-label="Tuesday">
          Tu
        </ToggleSolid>
        <ToggleSolid aria-label="Saturday">Sa</ToggleSolid>
      </Stack>
    </Stack>
  );
}
