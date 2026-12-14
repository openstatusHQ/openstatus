"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Inbox } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Dialog,
  DialogDescription,
  DialogTitle,
} from "@openstatus/ui/components/ui/dialog";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { InlineButton } from "@/components/common/button/inline-button";
import {
  EventList,
  EventRow,
  EventRowContent,
  EventRowDate,
  EventRowDetail,
  EventRowDuration,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import { TimelineFooter } from "@/components/content/detail/timeline";
import {
  DialogShell,
  DialogShellHeader,
  DialogShellSection,
} from "@/components/content/dialog-shell";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  type PageUpdateDelivery,
  deliveryPollInterval,
  deliveryUpdateIds,
  isDeliveryActive,
  noRecipientLabel,
} from "@/data/page-update-delivery";
import { useTRPC } from "@/lib/trpc/client";

type UpdateType = "status_report_update" | "maintenance_update";
type Failure = NonNullable<
  RouterOutputs["pageUpdateDelivery"]["failures"]
>[number];

const FAILURE_LIMIT = 100;

const CHANNEL_LABEL: Record<Failure["channel"], string> = {
  email: "Email",
  webhook: "Webhook",
  slack: "Slack",
  fanout: "All channels",
};

/** One query per timeline, so the page can prefetch it under the same key. */
export function useUpdateDeliveries(
  type: UpdateType,
  updates: { id: number }[],
) {
  const trpc = useTRPC();
  const activeSince = useRef<number | null>(null);
  const { data } = useQuery({
    ...trpc.pageUpdateDelivery.list.queryOptions({
      type,
      updateIds: deliveryUpdateIds(updates),
    }),
    // a new update changes the key; the other cards keep their line meanwhile
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const deliveries = query.state.data;
      const active =
        deliveries !== undefined &&
        [...deliveries.values()].some(isDeliveryActive);
      if (!active) {
        activeSince.current = null;
        return false;
      }
      const now = Date.now();
      activeSince.current ??= now;
      return deliveryPollInterval(now - activeSince.current);
    },
  });
  return data;
}

/** Renders nothing for an update that never went through the outbox. */
export function UpdateDelivery({
  type,
  updateId,
  delivery,
}: {
  type: UpdateType;
  updateId: number;
  delivery: PageUpdateDelivery | undefined;
}) {
  const [open, setOpen] = useState(false);

  if (!delivery || delivery.state === "none") return null;
  const noRecipients = noRecipientLabel(delivery);
  const notSent = delivery.state === "failed";

  return (
    <TimelineFooter>
      <Text tabular>
        <Text srOnly>Subscriber notifications: </Text>
        {delivery.state === "queued" ? (
          "Queued"
        ) : notSent ? (
          <InlineButton onClick={() => setOpen(true)}>Not sent</InlineButton>
        ) : noRecipients && !delivery.partial ? (
          noRecipients
        ) : (
          <>
            {`${delivery.delivered} delivered`}
            {delivery.pending > 0 ? ` · ${delivery.pending} pending` : null}
            {delivery.failed > 0 ? (
              <>
                {" · "}
                <InlineButton onClick={() => setOpen(true)}>
                  {`${delivery.failed} failed`}
                </InlineButton>
              </>
            ) : null}
            {delivery.partial ? (
              <>
                {" · "}
                <InlineButton onClick={() => setOpen(true)}>
                  not all sent
                </InlineButton>
              </>
            ) : null}
          </>
        )}
      </Text>
      {delivery.failed > 0 || notSent || delivery.partial ? (
        <UpdateDeliveryFailures
          type={type}
          updateId={updateId}
          failed={delivery.failed}
          notSent={notSent}
          partial={delivery.partial}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </TimelineFooter>
  );
}

function failuresDescription({
  failed,
  notSent,
  partial,
  shown,
}: {
  failed: number;
  notSent: boolean;
  partial: boolean;
  /** Recipient failures listed, once loaded. */
  shown: number | undefined;
}): string {
  if (notSent) {
    return "No subscriber was notified of this update: preparing the deliveries failed. Details are kept for 90 days.";
  }
  const parts: string[] = [];
  if (partial) {
    parts.push(
      "Preparing the deliveries stopped partway: the remaining subscribers were not notified of this update.",
    );
  }
  if (failed > 0) {
    parts.push(
      failed === 1
        ? "1 subscriber was not notified of this update."
        : `${failed} subscribers were not notified of this update.`,
    );
  }
  const listed =
    shown !== undefined && shown < failed
      ? `; ${shown} ${shown === 1 ? "is" : "are"} listed.`
      : ".";
  parts.push(`Details are kept for 90 days${listed}`);
  return parts.join(" ");
}

function UpdateDeliveryFailures({
  type,
  updateId,
  failed,
  notSent,
  partial,
  open,
  onOpenChange,
}: {
  type: UpdateType;
  updateId: number;
  failed: number;
  notSent: boolean;
  partial: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const {
    data: failures,
    isPending,
    isError,
  } = useQuery({
    ...trpc.pageUpdateDelivery.failures.queryOptions({
      type,
      updateId,
      limit: FAILURE_LIMIT,
    }),
    enabled: open,
  });
  // the fan-out's own dead letter is listed but is not a recipient
  const shown = failures?.filter(
    (failure) => failure.channel !== "fanout",
  ).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogShell scroll>
        <DialogShellHeader>
          <DialogTitle>
            {notSent
              ? "Notifications not sent"
              : partial && failed === 0
                ? "Notifications not all sent"
                : "Failed deliveries"}
          </DialogTitle>
          <DialogDescription>
            {failuresDescription({ failed, notSent, partial, shown })}
          </DialogDescription>
        </DialogShellHeader>
        <DialogShellSection edge="last">
          {isError ? (
            <Text as="p" size="sm" tone="destructive">
              The details could not be loaded. Close the dialog and try again.
            </Text>
          ) : isPending || !failures ? (
            <Text as="p" size="sm" tone="muted">
              Loading details…
            </Text>
          ) : failures.length === 0 ? (
            <EmptyStateContainer>
              <EmptyStateMedia>
                <Inbox />
              </EmptyStateMedia>
              <EmptyStateTitle>No details left</EmptyStateTitle>
              <EmptyStateDescription>
                These failures are older than 90 days; only their count is kept.
              </EmptyStateDescription>
            </EmptyStateContainer>
          ) : (
            <EventList>
              {failures.map((failure) => (
                <EventRow key={failure.id}>
                  <EventRowDate date={failure.diedAt} />
                  <EventRowStatus>
                    <Text>{CHANNEL_LABEL[failure.channel]}</Text>
                  </EventRowStatus>
                  <EventRowContent>
                    <EventRowTitle
                      empty={
                        failure.channel === "fanout"
                          ? partial
                            ? "Remaining subscribers"
                            : "Every subscriber"
                          : "Removed subscriber"
                      }
                    >
                      {failure.recipient ?? ""}
                    </EventRowTitle>
                  </EventRowContent>
                  <EventRowDuration>
                    {failure.attempts === 1
                      ? "1 attempt"
                      : `${failure.attempts} attempts`}
                  </EventRowDuration>
                  <EventRowDetail>
                    {failure.finalError ?? "No error recorded"}
                  </EventRowDetail>
                </EventRow>
              ))}
            </EventList>
          )}
        </DialogShellSection>
      </DialogShell>
    </Dialog>
  );
}
