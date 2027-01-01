"use client";

import { Inbox } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";

import {
  EventGroup,
  EventGroupCount,
  EventGroupHeader,
  EventGroupTitle,
} from "@/components/content/detail/event-group";
import {
  EventList,
  EventListMore,
} from "@/components/content/detail/event-list";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { DraftRow } from "@/components/drafts/draft-row";
import { usePaged } from "@/hooks/use-paged";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  // the most one call returns; drafts expire, so more than this is not expected
  const DRAFTS_PAGE = 200;
  const trpc = useTRPC();
  // an agent or a teammate drafts from elsewhere: poll, no push to wait on
  const { data: pending } = useQuery({
    ...trpc.draft.list.queryOptions({ limit: DRAFTS_PAGE }),
    refetchInterval: 60_000,
  });
  const { data: settled } = useQuery(
    trpc.draft.list.queryOptions({
      statuses: ["published", "discarded"],
      limit: DRAFTS_PAGE,
    }),
  );
  const waiting = (pending?.items ?? []).filter((draft) => !draft.expired);
  // an expired draft can still be read, and reopened by a new expiry
  const past = [
    ...(pending?.items ?? []).filter((draft) => draft.expired),
    ...(settled?.items ?? []),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const paged = usePaged(past);

  if (!pending) return null;

  return (
    <SectionGroup>
      <Section id="drafts">
        <SectionHeader>
          <SectionTitle>Drafts</SectionTitle>
          <SectionDescription>
            Status reports and maintenances written but not published. Nothing
            here shows on a status page or reaches a subscriber until someone
            publishes it.
          </SectionDescription>
        </SectionHeader>
        {waiting.length === 0 && past.length === 0 ? (
          <EmptyStateContainer>
            <EmptyStateMedia>
              <Inbox />
            </EmptyStateMedia>
            <EmptyStateTitle>No drafts</EmptyStateTitle>
            <EmptyStateDescription>
              A draft appears here when an agent prepares a status report or a
              maintenance, or when you save one as a draft.
            </EmptyStateDescription>
          </EmptyStateContainer>
        ) : (
          <Stack gap="6">
            <EventGroup>
              <EventGroupHeader>
                <EventGroupTitle>
                  To review
                  <EventGroupCount>{waiting.length}</EventGroupCount>
                </EventGroupTitle>
              </EventGroupHeader>
              <EventList>
                {waiting.map((draft) => (
                  <DraftRow key={draft.id} draft={draft} />
                ))}
              </EventList>
            </EventGroup>
            {past.length > 0 ? (
              <EventGroup>
                <EventGroupHeader>
                  <EventGroupTitle>
                    Past
                    {/* the total, which can be more than the rows loaded */}
                    <EventGroupCount>
                      {Math.max(
                        past.length,
                        (settled?.totalSize ?? 0) +
                          (pending?.items.length ?? 0) -
                          waiting.length,
                      )}
                    </EventGroupCount>
                  </EventGroupTitle>
                </EventGroupHeader>
                <EventList>
                  {paged.visible.map((draft) => (
                    <DraftRow key={draft.id} draft={draft} />
                  ))}
                  {paged.hasMore ? (
                    <EventListMore onClick={paged.showMore}>
                      Show older
                    </EventListMore>
                  ) : null}
                </EventList>
              </EventGroup>
            ) : null}
          </Stack>
        )}
      </Section>
    </SectionGroup>
  );
}
