"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Pause, Play, Show } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type WebhookEndpoint = RouterOutputs["webhook"]["list"][number];

interface DataTableRowActionsProps {
  row: Row<WebhookEndpoint>;
}

export function DataTableRowActions({ row }: DataTableRowActionsProps) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: trpc.webhook.pathKey() });
  const updateMutation = useMutation(
    trpc.webhook.update.mutationOptions({ onSuccess: invalidate }),
  );
  const deleteMutation = useMutation(
    trpc.webhook.delete.mutationOptions({ onSuccess: invalidate }),
  );
  const active = row.original.status === "active";

  return (
    <Stack direction="row" justify="end">
      <QuickActions
        actions={[
          {
            id: "open",
            label: "Open",
            icon: Show,
            variant: "default",
            onClick: () =>
              router.push(`/developers/webhooks/${row.original.id}`),
          },
          {
            id: "status",
            label: active ? "Disable" : "Enable",
            icon: active ? Pause : Play,
            variant: "default",
            onClick: async () => {
              const promise = updateMutation.mutateAsync({
                id: row.original.id,
                status: active ? "disabled" : "active",
              });
              toast.promise(promise, {
                loading: active ? "Disabling..." : "Enabling...",
                success: active ? "Disabled" : "Enabled",
                error: (error) => errorMessage(error),
              });
              await promise.catch(() => undefined);
            },
          },
        ]}
        deleteAction={{
          confirmationValue: "delete endpoint",
          description:
            "The endpoint and its delivery log are deleted, and nothing more is sent to it. This cannot be undone.",
          submitAction: async () => {
            await deleteMutation.mutateAsync({ id: row.original.id });
          },
        }}
      />
    </Stack>
  );
}
