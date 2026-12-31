"use client";

import { Delete } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { toast } from "sonner";

import { StatusDot } from "@/components/common/status/dot";
import {
  EventRow,
  EventRowActor,
  EventRowContent,
  EventRowDate,
  EventRowMenu,
  EventRowMeta,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import { QuickActions } from "@/components/dropdowns/quick-actions";
import {
  type DraftItem,
  draftExpiry,
  draftState,
  draftStateConfig,
  draftVerbLabel,
} from "@/data/drafts.client";
import { useNow } from "@/hooks/use-now";
import { errorMessage } from "@/lib/trpc/error";

import { useDraftActions } from "./use-draft-actions";

/** One draft in a list. The title opens the review screen, where it is published. */
export function DraftRow({ draft }: { draft: DraftItem }) {
  const now = useNow(60_000);
  const { discard } = useDraftActions();
  const state = draftState(draft);
  const config = draftStateConfig[state];
  const meta = [
    draftVerbLabel(draft.verb),
    draft.draftedBy === "agent" ? "by agent" : null,
    draftExpiry(draft, now),
    draft.summary?.text.replace(/\s+/g, " ").trim() || null,
  ].filter((item) => item !== null);

  return (
    <EventRow>
      <EventRowDate date={draft.createdAt} />
      <EventRowStatus>
        <StatusDot variant={config.variant} />
        <Text>{config.label}</Text>
      </EventRowStatus>
      <EventRowContent>
        <EventRowTitle href={`/drafts/${draft.id}`}>
          {draft.summary?.title ?? draftVerbLabel(draft.verb)}
        </EventRowTitle>
        <EventRowMeta>
          {meta.map((item, i) => (
            <Text key={i}>{item}</Text>
          ))}
        </EventRowMeta>
      </EventRowContent>
      <EventRowActor actor={draft.createdByUser} label="Drafted by" optional />
      <EventRowMenu>
        {draft.status === "pending" ? (
          <QuickActions
            actions={[
              {
                id: "discard",
                label: "Discard",
                icon: Delete,
                variant: "destructive",
                onClick: () =>
                  discard.mutate(
                    { id: draft.id },
                    {
                      onSuccess: () => toast.success("Draft discarded"),
                      onError: (error) => toast.error(errorMessage(error)),
                    },
                  ),
              },
            ]}
          />
        ) : null}
      </EventRowMenu>
    </EventRow>
  );
}
