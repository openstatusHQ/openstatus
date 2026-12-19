"use client";

import {
  builtinPlaybookSlugs,
  isBuiltinPlaybookSlug,
  PLAYBOOK_MAX_CUSTOM,
  playbookDefaultDescription,
  playbookDefaultTitle,
} from "@openstatus/db/src/schema/playbooks/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";

import { StatusDot } from "@/components/common/status/dot";
import {
  EventList,
  EventRow,
  EventRowActor,
  EventRowContent,
  EventRowDate,
  EventRowMenu,
  EventRowMeta,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";
import { PlaybookRowActions } from "@/components/data-table/playbooks/data-table-row-actions";
import { FormSheetPlaybookCreate } from "@/components/forms/playbook/sheet-create";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: playbooks } = useQuery(trpc.playbook.list.queryOptions());
  const custom = (playbooks ?? [])
    .map((p) => p.slug)
    .filter((slug) => !isBuiltinPlaybookSlug(slug));
  // built-in slugs always have a row, written or not
  const slugs = [...builtinPlaybookSlugs, ...custom];

  return (
    <SectionGroup>
      <Section id="playbooks">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>Playbooks</SectionTitle>
            <SectionDescription>
              Write down how your team runs things. The agent reads your
              playbooks before it drafts a status report, a maintenance notice
              or a postmortem, so your team and the agent are aligned by
              default.
            </SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            <FormSheetPlaybookCreate>
              <Button
                data-section="action"
                size="sm"
                disabled={custom.length >= PLAYBOOK_MAX_CUSTOM}
              >
                Create playbook
              </Button>
            </FormSheetPlaybookCreate>
          </SectionHeaderActions>
        </SectionHeaderRow>
        <EventList>
          {slugs.map((slug) => {
            const playbook = playbooks?.find((p) => p.slug === slug);
            return (
              <EventRow key={slug}>
                <EventRowDate date={playbook?.updatedAt} />
                <EventRowStatus>
                  <StatusDot variant={playbook ? "success" : "default"} />
                  <Text>{playbook ? "Written" : "Empty"}</Text>
                </EventRowStatus>
                <EventRowContent>
                  <EventRowTitle href={`/agents/playbooks/${slug}`}>
                    {playbook?.title ?? playbookDefaultTitle(slug)}
                  </EventRowTitle>
                  <EventRowMeta>
                    <Text>
                      {playbook?.description ??
                        playbookDefaultDescription(slug)}
                    </Text>
                  </EventRowMeta>
                </EventRowContent>
                <EventRowActor
                  actor={playbook?.updatedByUser ?? null}
                  label="Edited by"
                  optional
                />
                <EventRowMenu>
                  <PlaybookRowActions
                    slug={slug}
                    title={playbook?.title ?? playbookDefaultTitle(slug)}
                    written={Boolean(playbook)}
                  />
                </EventRowMenu>
              </EventRow>
            );
          })}
        </EventList>
      </Section>
    </SectionGroup>
  );
}
