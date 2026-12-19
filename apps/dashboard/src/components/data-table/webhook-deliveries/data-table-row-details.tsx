"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Refresh } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Code } from "@/components/common/code";
import { CopyRow } from "@/components/common/copy-row";
import {
  RowDetails,
  RowDetailsList,
  RowDetailsSection,
  RowDetailsTitle,
} from "@/components/content/table/row-details";
import { formatPayload, latestDelivery } from "@/data/webhooks.client";
import { formatDateTimeShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Delivery =
  RouterOutputs["webhookEndpoint"]["listDeliveries"]["data"][number];

function formatTimestamp(date: Date | null) {
  return date ? formatDateTimeShort(date) : "—";
}

export function DataTableRowDetails({
  row,
  endpointActive,
}: {
  row: Delivery;
  endpointActive: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: detail, isError: detailError } = useQuery(
    trpc.webhookEndpoint.getDelivery.queryOptions({ id: row.id }),
  );
  const replayMutation = useMutation(
    trpc.webhookEndpoint.replay.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.listDeliveries.infiniteQueryKey({
            endpointId: row.endpointId,
          }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.getDelivery.queryKey({ id: row.id }),
        });
      },
    }),
  );
  const delivery = latestDelivery(row, detail?.delivery);
  const canReplay = endpointActive && delivery.status !== "pending";

  return (
    <RowDetails>
      <Grid cols={{ base: "1", md: "3" }} gap="4">
        <RowDetailsSection wide>
          <RowDetailsTitle>Payload</RowDetailsTitle>
          {detail ? (
            <Code>{formatPayload(detail.payload)}</Code>
          ) : detailError ? (
            <Text as="p" tone="destructive" size="sm">
              The payload could not be loaded.
            </Text>
          ) : (
            <Text as="p" tone="muted" size="sm">
              Loading...
            </Text>
          )}
          <RowDetailsTitle>Response body</RowDetailsTitle>
          {delivery.responseBody ? (
            <Code>{delivery.responseBody}</Code>
          ) : (
            <Text as="p" tone="muted" size="sm">
              No response body recorded.
            </Text>
          )}
          {delivery.lastError ? (
            <>
              <RowDetailsTitle>Last error</RowDetailsTitle>
              <Code tone="destructive">{delivery.lastError}</Code>
            </>
          ) : null}
        </RowDetailsSection>
        <RowDetailsSection>
          <RowDetailsTitle>Delivery</RowDetailsTitle>
          <RowDetailsList>
            <CopyRow label="Delivery ID" value={String(delivery.id)} />
            <CopyRow label="Event ID" value={String(delivery.eventId)} />
            <CopyRow label="Status" value={delivery.status} />
            <CopyRow
              label="Response"
              value={
                delivery.responseStatus === null
                  ? "—"
                  : String(delivery.responseStatus)
              }
            />
            <CopyRow label="Attempts" value={String(delivery.attempts)} />
            <CopyRow
              label="Created"
              value={formatTimestamp(delivery.createdAt)}
            />
            <CopyRow
              label="Attempted"
              value={formatTimestamp(delivery.lastAttemptAt)}
            />
            <CopyRow
              label="Completed"
              value={formatTimestamp(delivery.completedAt)}
            />
          </RowDetailsList>
          <Stack direction="row" justify="end">
            <Button
              size="sm"
              variant="outline"
              disabled={!canReplay || replayMutation.isPending}
              title={
                canReplay
                  ? undefined
                  : endpointActive
                    ? "A pending delivery cannot be replayed"
                    : "Enable the endpoint to replay"
              }
              onClick={() => {
                const promise = replayMutation.mutateAsync({ id: delivery.id });
                toast.promise(promise, {
                  loading: "Replaying...",
                  success: "Replay queued",
                  error: (error) => errorMessage(error),
                });
              }}
            >
              <Refresh />
              Replay
            </Button>
          </Stack>
        </RowDetailsSection>
      </Grid>
    </RowDetails>
  );
}
