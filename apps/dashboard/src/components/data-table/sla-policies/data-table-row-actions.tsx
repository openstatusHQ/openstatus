"use client";

import type { RouterOutputs } from "@openstatus/api";
import { pagePolicyConfigurationSchema } from "@openstatus/db/src/schema/sla_policies/validation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useRef } from "react";

import { HiddenTrigger } from "@/components/common/button/hidden-trigger";
import { QuickActions } from "@/components/dropdowns/quick-actions";
import {
  FormSheetSlaPolicy,
  toSlaPolicyInput,
} from "@/components/forms/sla-policy/sheet";
import { getActions } from "@/data/notifications.client";
import { useTRPC } from "@/lib/trpc/client";

type SlaPolicy = RouterOutputs["slaPolicy"]["list"][number];

export function DataTableRowActions({ row }: { row: Row<SlaPolicy> }) {
  const policy = row.original;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // pages and monitors carry their policy, and the history is judged by it
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: trpc.slaPolicy.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.page.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
  };
  const updateMutation = useMutation(
    trpc.slaPolicy.update.mutationOptions({ onSuccess: invalidate }),
  );
  const deleteMutation = useMutation(
    trpc.slaPolicy.delete.mutationOptions({ onSuccess: invalidate }),
  );
  const weights = pagePolicyConfigurationSchema.safeParse(policy.configuration);
  const attached = policy.pages.length + policy.monitors.length;

  return (
    <>
      <QuickActions
        actions={getActions({ edit: () => buttonRef.current?.click() })}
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
      <FormSheetSlaPolicy
        typeLocked
        defaultValues={{
          name: policy.name,
          type: policy.type,
          target: policy.target / 1000,
          isDefault: policy.isDefault,
          ...(weights.success ? weights.data.impactWeights : {}),
        }}
        onSubmit={async (values) => {
          await updateMutation.mutateAsync({
            id: policy.id,
            ...toSlaPolicyInput(values),
          });
        }}
      >
        <HiddenTrigger ref={buttonRef}>Open sheet</HiddenTrigger>
      </FormSheetSlaPolicy>
    </>
  );
}
