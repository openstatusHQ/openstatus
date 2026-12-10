"use client";

import type { RouterOutputs } from "@openstatus/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useState } from "react";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import {
  FormSheetPolicy,
  toPolicyInput,
} from "@/components/forms/policy/sheet";
import { getActions } from "@/data/notifications.client";
import { useTRPC } from "@/lib/trpc/client";

type Policy = RouterOutputs["policy"]["list"][number];

export function DataTableRowActions({ row }: { row: Row<Policy> }) {
  const policy = row.original;
  const [editOpen, setEditOpen] = useState(false);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // pages and monitors carry their policy, and the history is judged by it
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: trpc.policy.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.page.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
  };
  const updateMutation = useMutation(
    trpc.policy.update.mutationOptions({ onSuccess: invalidate }),
  );
  const deleteMutation = useMutation(
    trpc.policy.delete.mutationOptions({ onSuccess: invalidate }),
  );
  const attached = policy.pages.length + policy.monitors.length;

  return (
    <>
      <QuickActions
        actions={getActions({ edit: () => setEditOpen(true) })}
        deleteAction={{
          description:
            attached > 0
              ? `${attached} ${attached === 1 ? "entry loses" : "entries lose"} their target: ${[
                  ...policy.pages.map((p) => p.title),
                  ...policy.monitors.map((m) => m.name),
                ].join(", ")}.`
              : undefined,
          confirmationValue: policy.name,
          submitAction: async () => {
            await deleteMutation.mutateAsync({ id: policy.id });
          },
        }}
      />
      <FormSheetPolicy
        typeLocked
        open={editOpen}
        onOpenChange={setEditOpen}
        defaultValues={{
          name: policy.name,
          type: policy.type,
          target: policy.target / 1000,
          isDefault: policy.isDefault,
        }}
        onSubmit={async (values) => {
          await updateMutation.mutateAsync({
            id: policy.id,
            ...toPolicyInput(values),
          });
        }}
      />
    </>
  );
}
