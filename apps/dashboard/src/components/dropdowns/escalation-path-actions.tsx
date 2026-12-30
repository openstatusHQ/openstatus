"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Pause, Play } from "@openstatus/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Path = NonNullable<RouterOutputs["escalationPath"]["list"]>[number];

export function useUpdateEscalationPath(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.escalationPath.update.mutationOptions({
      onSuccess: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.escalationPath.get.queryKey({ id }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.escalationPath.list.queryKey(),
          }),
        ]),
    }),
  );
}

/** Deletes the path and drops its cached queries. */
function useDeleteEscalationPath(id: number, onDeleted?: () => void) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const remove = useMutation(trpc.escalationPath.delete.mutationOptions());
  return async () => {
    await remove.mutateAsync({ id });
    onDeleted?.();
    await queryClient.invalidateQueries({
      queryKey: trpc.escalationPath.list.queryKey(),
    });
    queryClient.removeQueries({
      queryKey: trpc.escalationPath.get.queryKey({ id }),
    });
  };
}

/** Enables or disables the path, with its toast. */
export function useToggleEscalationPath(path: Pick<Path, "id" | "enabled">) {
  const update = useUpdateEscalationPath(path.id);
  return {
    isPending: update.isPending,
    set: async (enabled: boolean) => {
      const promise = update.mutateAsync({ id: path.id, enabled });
      toast.promise(promise, {
        loading: enabled ? "Enabling..." : "Disabling...",
        success: enabled ? "Enabled" : "Disabled",
        error: (error) => errorMessage(error),
      });
      await promise.catch(() => undefined);
    },
  };
}

/** Enable, disable or delete a path. */
export function EscalationPathActions({
  path,
  onDeleted,
}: {
  path: Pick<Path, "id" | "name" | "enabled">;
  onDeleted?: () => void;
}) {
  const status = useToggleEscalationPath(path);
  const remove = useDeleteEscalationPath(path.id, onDeleted);

  return (
    <QuickActions
      actions={[
        {
          id: "status",
          label: path.enabled ? "Disable" : "Enable",
          icon: path.enabled ? Pause : Play,
          variant: "default",
          onClick: () => status.set(!path.enabled),
        },
      ]}
      deleteAction={{
        confirmationValue: path.name,
        description:
          "The path and its steps are deleted and no new alert starts it. Escalations already running carry on to their end. This cannot be undone.",
        submitAction: remove,
      }}
    />
  );
}
