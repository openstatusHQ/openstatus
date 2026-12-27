"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Pause, Play } from "@openstatus/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Source = NonNullable<RouterOutputs["alertSource"]["get"]>;

export function useUpdateAlertSource(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.alertSource.update.mutationOptions({
      onSuccess: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.alertSource.get.queryKey({ id }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.alertSource.getSecret.queryKey({ id }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.alertSource.getSigningSecret.queryKey({ id }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.alertSource.list.queryKey(),
          }),
        ]),
    }),
  );
}

/** Deletes the source and drops its cached queries; shared by the menu and the danger zone. */
export function useDeleteAlertSource(id: number, onDeleted?: () => void) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const remove = useMutation(trpc.alertSource.delete.mutationOptions());
  return async () => {
    await remove.mutateAsync({ id });
    onDeleted?.();
    await queryClient.invalidateQueries({
      queryKey: trpc.alertSource.list.queryKey(),
    });
    queryClient.removeQueries({
      queryKey: trpc.alertSource.get.queryKey({ id }),
    });
    queryClient.removeQueries({
      queryKey: trpc.alertSource.getSecret.queryKey({ id }),
    });
    queryClient.removeQueries({
      queryKey: trpc.alertSource.getSigningSecret.queryKey({ id }),
    });
  };
}

export const ALERT_SOURCE_DELETE_DESCRIPTION =
  "The source, its URL and its request log are deleted. This cannot be undone.";

/** Enables or disables the source, with its toast. */
function useToggleAlertSource(source: Source) {
  const update = useUpdateAlertSource(source.id);
  const active = source.status === "active";
  return {
    active,
    isPending: update.isPending,
    toggle: async () => {
      const promise = update.mutateAsync({
        id: source.id,
        status: active ? "disabled" : "active",
      });
      toast.promise(promise, {
        loading: active ? "Disabling..." : "Enabling...",
        success: active ? "Disabled" : "Enabled",
        error: (error) => errorMessage(error),
      });
      await promise.catch(() => undefined);
    },
  };
}

/** Enable, disable or delete a source. */
export function AlertSourceActions({
  source,
  onDeleted,
}: {
  source: Source;
  onDeleted?: () => void;
}) {
  const status = useToggleAlertSource(source);
  const remove = useDeleteAlertSource(source.id, onDeleted);

  return (
    <QuickActions
      actions={[
        {
          id: "status",
          label: status.active ? "Disable" : "Enable",
          icon: status.active ? Pause : Play,
          variant: "default",
          onClick: status.toggle,
        },
      ]}
      deleteAction={{
        confirmationValue: source.name,
        description: ALERT_SOURCE_DELETE_DESCRIPTION,
        submitAction: remove,
      }}
    />
  );
}
