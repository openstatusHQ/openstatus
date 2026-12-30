"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormSheetPrivateLocation } from "@/components/forms/private-location/sheet";
import { useTRPC } from "@/lib/trpc/client";

/**
 * Create sheet with the mutation attached. `children` is the trigger.
 * On a plan without private locations, `open` shows the upgrade dialog instead.
 */
export function FormSheetPrivateLocationCreate({
  children,
  open,
  onOpenChange,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const createPrivateLocationMutation = useMutation(
    trpc.privateLocation.new.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.privateLocation.list.queryKey(),
        });
      },
    }),
  );

  if (!workspace) return null;

  if (workspace.limits["private-locations"] === false) {
    return (
      <UpgradeDialog
        open={open}
        onOpenChange={onOpenChange}
        limit="private-locations"
      />
    );
  }

  return (
    <FormSheetPrivateLocation
      open={open}
      onOpenChange={onOpenChange}
      monitors={monitors ?? []}
      onSubmit={async (values) => {
        await createPrivateLocationMutation.mutateAsync({
          name: values.name,
          monitors: values.monitors,
          token: values.token,
          metadata: Object.fromEntries(
            values.metadata.map((m) => [m.key, m.value]),
          ),
        });
      }}
    >
      {children}
    </FormSheetPrivateLocation>
  );
}
