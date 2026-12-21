"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Copy, Edit } from "@openstatus/icons";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useRef } from "react";

import { HiddenTrigger } from "@/components/common/button/hidden-trigger";
import { QuickActions } from "@/components/dropdowns/quick-actions";
import { FormSheetEnvironmentVariable } from "@/components/forms/environment-variable/sheet";
import {
  monitorsReferencing,
  variableUsageDescription,
} from "@/lib/environment-variable-usage";
import { useTRPC } from "@/lib/trpc/client";

type EnvironmentVariable = RouterOutputs["environmentVariable"]["list"][number];

export function DataTableRowActions({
  row,
}: {
  row: Row<EnvironmentVariable>;
}) {
  const { key, value } = row.original;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { copy } = useCopyToClipboard();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: trpc.environmentVariable.list.queryKey(),
    });
  const updateMutation = useMutation(
    trpc.environmentVariable.update.mutationOptions({ onSuccess: invalidate }),
  );
  const deleteMutation = useMutation(
    trpc.environmentVariable.delete.mutationOptions({ onSuccess: invalidate }),
  );

  return (
    <>
      <QuickActions
        actions={[
          {
            id: "edit",
            label: "Edit",
            icon: Edit,
            variant: "default",
            onClick: () => buttonRef.current?.click(),
          },
          {
            id: "copy",
            label: "Copy reference",
            icon: Copy,
            variant: "default",
            onClick: () => {
              void copy(`{{${key}}}`, {
                withToast: true,
                successMessage: `Copied {{${key}}}`,
              });
            },
          },
        ]}
        deleteAction={{
          confirmationValue: key,
          description: variableUsageDescription(
            key,
            monitors && monitorsReferencing(monitors, key),
          ),
          submitAction: async () => {
            await deleteMutation.mutateAsync({ key });
          },
        }}
      />
      <FormSheetEnvironmentVariable
        defaultValues={{ key, value }}
        // the key is read-only when editing
        takenKeys={[]}
        onSubmit={async (values) => {
          await updateMutation.mutateAsync({ key, value: values.value });
        }}
      >
        <HiddenTrigger ref={buttonRef}>Open sheet</HiddenTrigger>
      </FormSheetEnvironmentVariable>
    </>
  );
}
