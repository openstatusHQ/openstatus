import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { CardContent } from "@openstatus/ui/components/ui/card";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import { Select, SelectValue } from "@openstatus/ui/components/ui/select";

import { Pill } from "@/components/common/badge/pill";
import { StepBadge } from "@/components/common/badge/step-badge";
import { Card } from "@/components/common/card/card";
import { InlineCode } from "@/components/common/inline/code";
import {
  BareSelectTrigger,
  InlineCommandCheck,
  InlineCommandCount,
  InlineCommandMeta,
  InlineControlButton,
  InlineControlGroup,
  InlineSelectContent,
  InlineSelectItem,
  InlineSelectMeta,
  InlineSelectTrigger,
} from "@/components/common/inline/control";
import { SearchField } from "@/components/common/inline/search-field";
import { Link } from "@/components/common/link/link";
import { Count, RowCheck, RowMeta } from "@/components/common/list/row";
import { Tag, TagList, TagMark } from "@/components/common/tag/tag";
import {
  NavMenuCheck,
  NavMenuHeader,
  NavMenuMeta,
} from "@/components/content/nav/menu";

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
      <Stack direction="row" gap="2" align="center">
        <NavMenuCheck checked />
        <Text size="sm">Acme Inc.</Text>
        <NavMenuMeta>acme</NavMenuMeta>
      </Stack>
      <NavMenuHeader>
        <Stack gap="0">
          <Text size="sm" weight="medium">
            Maximilian Kaske
          </Text>
          <Text size="xs" tone="muted">
            max@openstatus.dev
          </Text>
        </Stack>
      </NavMenuHeader>
      <Stack direction="row" gap="2" align="center">
        <RowCheck checked />
        <Text size="sm">Number of requests</Text>
        <Count>12</Count>
        <RowMeta>Public</RowMeta>
      </Stack>
      <Card>
        <CardContent>
          <Text size="sm">A container inside the page's card.</Text>
        </CardContent>
      </Card>
      <Stack direction="row" gap="4" align="center">
        <TagMark color="#00008b" />
        <Tag color="#ad3e00">billing</Tag>
        <TagList
          tags={[
            { name: "api", color: "#00008b" },
            { name: "web", color: "#ad3e00" },
            { name: "internal", color: "#0f766e" },
            { name: "eu", color: "#7c3aed" },
            { name: "customer-facing", color: "#be123c" },
          ]}
        />
      </Stack>
      <InlineControlGroup>
        <SearchField
          aria-label="Search monitors"
          placeholder="Search by name, url…"
        />
        <InlineControlButton label="Period">Last day</InlineControlButton>
        <InlineControlButton label="Tags">api, web</InlineControlButton>
        <Select defaultValue="1d">
          <InlineSelectTrigger label="Period">
            <SelectValue />
          </InlineSelectTrigger>
          <InlineSelectContent>
            <InlineSelectItem value="1d">
              Last day
              <InlineSelectMeta>Default</InlineSelectMeta>
            </InlineSelectItem>
            <InlineSelectItem value="7d" locked>
              Last 7 days
            </InlineSelectItem>
          </InlineSelectContent>
        </Select>
        <Select defaultValue="p95">
          <BareSelectTrigger>
            <InlineControlButton label="Quantile">
              <SelectValue />
            </InlineControlButton>
          </BareSelectTrigger>
          <InlineSelectContent>
            <InlineSelectItem value="p95">p95</InlineSelectItem>
            <InlineSelectItem value="p99">p99</InlineSelectItem>
          </InlineSelectContent>
        </Select>
      </InlineControlGroup>
      <Command>
        <SearchField
          variant="list"
          aria-label="Search tags"
          placeholder="Search tags…"
        />
        <CommandList>
          <CommandGroup>
            <CommandItem>
              <InlineCommandCheck checked />
              <Text truncate>api</Text>
              <InlineCommandMeta>
                <InlineCommandCount>12</InlineCommandCount>
              </InlineCommandMeta>
            </CommandItem>
            <CommandItem>
              <InlineCommandCheck checked={false} />
              <Text truncate>web</Text>
              <InlineCommandMeta>
                <InlineCommandCount>3</InlineCommandCount>
              </InlineCommandMeta>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </Stack>
  );
}
