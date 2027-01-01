import { Notification } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";

import {
  ActionCard,
  ActionCardDescription,
  ActionCardGroup,
  ActionCardHeader,
  ActionCardIcon,
  ActionCardLock,
  ActionOption,
  ActionCardTitle,
} from "@/components/content/action-card";

export function ActionCardFixture() {
  return (
    <Stack direction="column" gap="4">
      <ActionCardGroup cols="4">
        <ActionOption icon={Notification}>Available</ActionOption>
        <ActionOption icon={Notification} locked>
          Locked
        </ActionOption>
        <ActionOption icon={Notification} href="#">
          A link
        </ActionOption>
      </ActionCardGroup>
      <ActionCardGroup cols="3">
        {[false, true].map((locked) => (
          <ActionCard fill key={String(locked)}>
            <ActionCardHeader>
              <Stack direction="row" align="center" gap="2">
                <ActionCardIcon>
                  <Icon icon={Notification} size="3" />
                </ActionCardIcon>
                <ActionCardTitle>
                  {locked ? "Locked" : "Available"}
                </ActionCardTitle>
                {locked ? <ActionCardLock /> : null}
              </Stack>
              <ActionCardDescription>Send notifications</ActionCardDescription>
            </ActionCardHeader>
          </ActionCard>
        ))}
      </ActionCardGroup>
    </Stack>
  );
}
