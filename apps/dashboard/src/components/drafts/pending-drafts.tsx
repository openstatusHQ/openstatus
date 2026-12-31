"use client";

import { useQuery } from "@tanstack/react-query";

import {
  EventGroup,
  EventGroupCount,
  EventGroupHeader,
  EventGroupTitle,
} from "@/components/content/detail/event-group";
import { EventList } from "@/components/content/detail/event-list";
import { useTRPC } from "@/lib/trpc/client";

import { DraftRow } from "./draft-row";

/**
 * The drafts waiting on one status report or maintenance, on that row's own
 * page. Renders nothing when there are none.
 */
export function PendingDrafts({
  subjectType,
  subjectId,
}: {
  subjectType: "status_report" | "maintenance";
  subjectId: number;
}) {
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.draft.list.queryOptions({ subjectType, subjectId }),
  );
  const drafts = data?.items ?? [];
  if (drafts.length === 0) return null;

  return (
    <EventGroup>
      <EventGroupHeader>
        <EventGroupTitle>
          Drafts
          <EventGroupCount>{drafts.length}</EventGroupCount>
        </EventGroupTitle>
      </EventGroupHeader>
      <EventList>
        {drafts.map((draft) => (
          <DraftRow key={draft.id} draft={draft} />
        ))}
      </EventList>
    </EventGroup>
  );
}
