import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import { Pill } from "@/components/common/badge/pill";
import { StepBadge } from "@/components/common/badge/step-badge";
import { InlineCode } from "@/components/common/inline/code";
import { Link } from "@/components/common/link/link";

export function InlineFixture() {
  return (
    <Stack gap="4">
      <Text size="sm">
        Set <InlineCode>timeout</InlineCode>,{" "}
        <InlineCode variant="chip">retry</InlineCode>,{" "}
        <InlineCode variant="literal">--no-wait</InlineCode> or{" "}
        <InlineCode variant="muted" size="xs">
          degradedAfter
        </InlineCode>{" "}
        in the config.
      </Text>
      <Stack direction="row" gap="4" align="center">
        <Link href="/monitors">Internal link</Link>
        <Link href="/monitors" weight="normal">
          Normal weight
        </Link>
        <Link href="https://docs.openstatus.dev">External link</Link>
      </Stack>
      <Stack direction="row" gap="2" align="center">
        <Pill label="region" value="ams" />
        <Pill label="status" value="200" variant="outline" />
      </Stack>
      <Stack direction="row" gap="2" align="center">
        <StepBadge index={1} done />
        <StepBadge index={2} done={false} />
      </Stack>
    </Stack>
  );
}
