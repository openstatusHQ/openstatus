import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import { Code } from "@/components/common/code";

/**
 * Copyable code blocks, each under a muted line that says what it is: example
 * prompts, commands, the tools of a group.
 */
export function CodeList({
  items,
}: {
  items: { label: React.ReactNode; code: string }[];
}) {
  return (
    <Stack as="ul" gap="2">
      {items.map((item) => (
        <Stack as="li" gap="0.5" key={item.code}>
          <Text as="p" tone="muted" size="xs">
            {item.label}
          </Text>
          <Code>{item.code}</Code>
        </Stack>
      ))}
    </Stack>
  );
}
