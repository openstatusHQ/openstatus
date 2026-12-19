import { Stack } from "@openstatus/ui/components/custom/stack";
import { ButtonGroup } from "@openstatus/ui/components/ui/button-group";

import { CreateButton } from "@/components/common/button/create";
import { SplitButtonTrigger } from "@/components/common/button/split-button";

/** `C` clicks the first one that is enabled. */
export function CreateButtonFixture() {
  return (
    <Stack direction="row" gap="4" align="center" wrap>
      <CreateButton disabled>Create playbook</CreateButton>
      <CreateButton>Create subscriber</CreateButton>
      <CreateButton href="/monitors/create">Create monitor</CreateButton>
      <CreateButton limit="monitors">Create monitor</CreateButton>
      <ButtonGroup>
        <CreateButton>Create status report</CreateButton>
        <SplitButtonTrigger aria-label="More create options" />
      </ButtonGroup>
    </Stack>
  );
}
