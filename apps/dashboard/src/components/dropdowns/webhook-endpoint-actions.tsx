"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Edit, Pause, Play, Send } from "@openstatus/icons";
import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import { EditWebhookEndpointSheet } from "@/components/forms/webhook-endpoint/sheet";
import { endpointHost } from "@/data/webhooks.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Endpoint = RouterOutputs["webhookEndpoint"]["get"];

export function useSetWebhookEndpointStatus(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    trpc.webhookEndpoint.update.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.list.queryKey(),
        });
        // disabling fails the pending deliveries
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.listDeliveries.infiniteQueryKey({
            endpointId: id,
          }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.getDelivery.pathKey(),
        });
        // awaited: the action stays pending until the new status is on screen
        return queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.get.queryKey({ id }),
        });
      },
    }),
  );
  // the "…" menu and the panel row each call this hook: one guard for both
  const isPending =
    useIsMutating({
      mutationKey: trpc.webhookEndpoint.update.mutationKey(),
      // a status change only: saving the edit sheet is not this action
      predicate: ({ state }) => {
        const variables = state.variables as
          | { id?: number; status?: unknown }
          | undefined;
        return variables?.id === id && variables.status !== undefined;
      },
    }) > 0;
  return {
    isPending,
    set: async (status: Endpoint["status"]) => {
      const disabling = status === "disabled";
      const promise = mutation.mutateAsync({ id, status });
      toast.promise(promise, {
        loading: disabling ? "Disabling..." : "Enabling...",
        success: disabling ? "Disabled" : "Enabled",
        error: (error) => errorMessage(error),
      });
      await promise.catch(() => undefined);
    },
  };
}

/** Queues a `webhook.test` delivery, with its toast; one at a time. */
export function useSendWebhookTestEvent(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    trpc.webhookEndpoint.sendTest.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.listDeliveries.infiniteQueryKey({
            endpointId: id,
          }),
        }),
    }),
  );
  async function send() {
    const promise = mutation.mutateAsync({ id });
    toast.promise(promise, {
      loading: "Sending...",
      success: "Test event queued",
      error: (error) => errorMessage(error),
    });
    await promise.catch(() => undefined);
  }
  return { send, isPending: mutation.isPending };
}

/** The endpoint's menu, the same in the list and on its page. */
export function WebhookEndpointActions({
  endpoint,
  onDeleted,
}: {
  endpoint: Endpoint;
  onDeleted?: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const id = endpoint.id;
  const active = endpoint.status === "active";
  const test = useSendWebhookTestEvent(id);

  const status = useSetWebhookEndpointStatus(id);
  const deliveriesKey = trpc.webhookEndpoint.listDeliveries.infiniteQueryKey({
    endpointId: id,
  });
  const deleteMutation = useMutation(
    trpc.webhookEndpoint.delete.mutationOptions(),
  );

  return (
    <>
      <QuickActions
        actions={[
          {
            id: "send-test",
            label: "Send test",
            icon: Send,
            variant: "default",
            // a disabled endpoint is sent nothing
            onClick: active && !test.isPending ? test.send : undefined,
          },
          {
            id: "edit",
            label: "Edit",
            icon: Edit,
            variant: "default",
            onClick: () => setEditOpen(true),
          },
          {
            id: "status",
            label: active ? "Disable" : "Enable",
            icon: active ? Pause : Play,
            variant: "default",
            onClick: status.isPending
              ? undefined
              : () => status.set(active ? "disabled" : "active"),
          },
        ]}
        deleteAction={{
          confirmationValue: endpointHost(endpoint.url),
          description:
            "The endpoint and its delivery log are deleted, and nothing more is sent to it. This cannot be undone.",
          submitAction: async () => {
            await deleteMutation.mutateAsync({ id });
            onDeleted?.();
            await queryClient.invalidateQueries({
              queryKey: trpc.webhookEndpoint.list.queryKey(),
            });
            queryClient.removeQueries({
              queryKey: trpc.webhookEndpoint.get.queryKey({ id }),
            });
            queryClient.removeQueries({
              queryKey: trpc.webhookEndpoint.getSecret.queryKey({ id }),
            });
            queryClient.removeQueries({ queryKey: deliveriesKey });
          },
        }}
      />
      <EditWebhookEndpointSheet
        endpoint={endpoint}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </>
  );
}
