import { Inbox } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

const TONES = [
  "foreground",
  "muted",
  "success",
  "warning",
  "destructive",
  "info",
] as const;

const SIZES = ["xs", "sm", "base", "lg", "xl", "2xl"] as const;

export function PrimitivesFixture() {
  return (
    <Stack gap="6">
      <Stack direction="row" gap="4" align="baseline" wrap>
        {SIZES.map((size) => (
          <Text key={size} size={size}>
            Text {size}
          </Text>
        ))}
      </Stack>
      <Stack direction="row" gap="4" align="center" wrap>
        {TONES.map((tone) => (
          <Stack key={tone} direction="row" gap="1.5" align="center">
            <Icon icon={Inbox} tone={tone} />
            <Text size="sm" tone={tone}>
              {tone}
            </Text>
          </Stack>
        ))}
      </Stack>
      <Stack direction="row" gap="2" align="center">
        <Icon icon={Inbox} size="3" />
        <Icon icon={Inbox} size="4" />
        <Icon icon={Inbox} size="6" />
        <Icon icon={Inbox} size="8" dim />
        <Text size="sm" tone="muted" push>
          pushed to the end
        </Text>
      </Stack>
      <Grid cols={{ base: "2", md: "4" }} gap="4">
        <Text size="sm" weight="medium">
          medium
        </Text>
        <Text size="sm" font="mono" tabular>
          1,234.56
        </Text>
        <Text size="sm" truncate>
          A long line that is cut with an ellipsis in a narrow column
        </Text>
        <Text size="sm" transform="uppercase" tone="muted">
          uppercase
        </Text>
      </Grid>
    </Stack>
  );
}
