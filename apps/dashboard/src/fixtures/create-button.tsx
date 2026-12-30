"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { ButtonGroup } from "@openstatus/ui/components/ui/button-group";
import { useState } from "react";

import { CreateButton } from "@/components/common/button/create";
import { SplitButtonTrigger } from "@/components/common/button/split-button";

/** `C` clicks the first one that is enabled. */
export function CreateButtonFixture() {
  const [opened, setOpened] = useState<string>();
  return (
    <Stack direction="row" gap="4" align="center" wrap>
      <CreateButton disabled>Create playbook</CreateButton>
      <CreateButton onClick={() => setOpened("the sheet")}>
        Create subscriber
      </CreateButton>
      <CreateButton href="/monitors/create">Create monitor</CreateButton>
      <CreateButton
        limit="monitors"
        onClick={() => setOpened("the upgrade dialog")}
      >
        Create monitor
      </CreateButton>
      <ButtonGroup>
        <CreateButton onClick={() => setOpened("the report sheet")}>
          Create status report
        </CreateButton>
        <SplitButtonTrigger aria-label="More create options" />
      </ButtonGroup>
      {opened ? (
        <Text size="sm" tone="muted">
          Opens {opened}
        </Text>
      ) : null}
    </Stack>
  );
}
