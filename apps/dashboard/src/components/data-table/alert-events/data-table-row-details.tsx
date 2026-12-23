"use client";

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
import {
  alertEventResultSummary,
  alertEventStatusConfig,
  formatAlertBody,
} from "@/data/alert-sources.client";
import { formatDateTimeShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

import type { AlertEventRow } from "./columns";

function formatTimestamp(date: Date | null) {
  return date ? formatDateTimeShort(date) : "—";
}

export function DataTableRowDetails({ row }: { row: AlertEventRow }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: event, isError } = useQuery(
    trpc.alertSource.getEvent.queryOptions({ id: row.id }),
  );
  const replay = useMutation(
    trpc.alertSource.replayEvent.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.alertSource.listEvents.queryKey({
            sourceId: row.sourceId,
          }),
        }),
    }),
  );
  const canReplay = row.status === "failed" && Boolean(event?.body);
  const headers = Object.entries(event?.headers ?? row.headers ?? {});

  return (
    <RowDetails>
      <Grid cols={{ base: "1", md: "3" }} gap="4">
        <RowDetailsSection wide>
          <RowDetailsTitle>Body</RowDetailsTitle>
          {event?.body ? (
            <Code>{formatAlertBody(event.body)}</Code>
          ) : isError ? (
            <Text as="p" tone="destructive" size="sm">
              The body could not be loaded.
            </Text>
          ) : event ? (
            <Text as="p" tone="muted" size="sm">
              {row.status === "rejected"
                ? "A rejected request keeps no body."
                : "The body is no longer kept."}
            </Text>
          ) : (
            <Text as="p" tone="muted" size="sm">
              Loading...
            </Text>
          )}
          {row.error ? (
            <>
              <RowDetailsTitle>Error</RowDetailsTitle>
              <Code tone="destructive">{row.error}</Code>
            </>
          ) : null}
          {headers.length > 0 ? (
            <>
              <RowDetailsTitle>Headers</RowDetailsTitle>
              <RowDetailsList>
                {headers.map(([name, value]) => (
                  <CopyRow key={name} label={name} value={value} />
                ))}
              </RowDetailsList>
            </>
          ) : null}
        </RowDetailsSection>
        <RowDetailsSection>
          <RowDetailsTitle>Request</RowDetailsTitle>
          <RowDetailsList>
            <CopyRow label="Event ID" value={String(row.id)} />
            <CopyRow
              label="Status"
              value={alertEventStatusConfig[row.status].label}
            />
            <CopyRow label="Delivery ID" value={row.deliveryId ?? "—"} />
            <CopyRow
              label="Result"
              value={alertEventResultSummary(row.result)}
            />
            <CopyRow label="Received" value={formatTimestamp(row.receivedAt)} />
            <CopyRow
              label="Processed"
              value={formatTimestamp(row.processedAt)}
            />
          </RowDetailsList>
          {row.status === "failed" ? (
            <Stack gap="2">
              <Stack direction="row" justify="end">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canReplay || replay.isPending}
                  title={
                    canReplay
                      ? undefined
                      : "The body is no longer kept to replay"
                  }
                  onClick={() => {
                    const promise = replay.mutateAsync({ id: row.id });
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
              <Text as="p" tone="muted" size="xs" align="right" wrap="pre">
                A replay is applied as a new request now, after anything
                received since.
              </Text>
            </Stack>
          ) : null}
        </RowDetailsSection>
      </Grid>
    </RowDetails>
  );
}
