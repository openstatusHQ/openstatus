"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { FormSheetMaintenanceWindow } from "@/components/forms/maintenance-window/sheet";
import { useTRPC } from "@/lib/trpc/client";

/** Create sheet with the mutation attached. `children` is the trigger. */
export function FormSheetMaintenanceWindowCreate({
  children,
  open,
  onOpenChange,
  defaultMonitorId,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Preselects a monitor; the picker stays editable. */
  defaultMonitorId?: number;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const createMutation = useMutation(
    trpc.maintenanceWindow.create.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.maintenanceWindow.list.queryKey(),
        });
        // each monitor carries its maintenance state
        queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
      },
    }),
  );

  return (
    <FormSheetMaintenanceWindow
      open={open}
      onOpenChange={onOpenChange}
      monitors={monitors ?? []}
      defaultValues={
        defaultMonitorId === undefined
          ? undefined
          : { monitorIds: [defaultMonitorId] }
      }
      onSubmit={async (values) => {
        await createMutation.mutateAsync(values);
      }}
    >
      {children}
    </FormSheetMaintenanceWindow>
  );
}
