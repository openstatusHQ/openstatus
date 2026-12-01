"use client";

import { Shield } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notFound } from "next/navigation";

import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";
import { columns } from "@/components/data-table/sla-policies/columns";
import {
  FormSheetSlaPolicy,
  toSlaPolicyInput,
} from "@/components/forms/sla-policy/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: policies } = useQuery(trpc.slaPolicy.list.queryOptions());
  const createMutation = useMutation(
    trpc.slaPolicy.create.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: trpc.slaPolicy.pathKey() });
        // a new default applies to pages and monitors right away
        queryClient.invalidateQueries({ queryKey: trpc.page.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
      },
    }),
  );

  if (!policies || !workspace) return null;
  if (!workspace.features.includes("sla-policy")) notFound();

  const create = (
    <FormSheetSlaPolicy
      onSubmit={async (values) => {
        await createMutation.mutateAsync(toSlaPolicyInput(values));
      }}
    >
      <Button data-section="action" size="sm">
        Create SLA policy
      </Button>
    </FormSheetSlaPolicy>
  );

  return (
    <SectionGroup>
      <SectionHeaderRow>
        <SectionHeader>
          <SectionTitle>SLA policies</SectionTitle>
          <SectionDescription>
            An availability target and how it is measured, defined once and
            attached to status pages or monitors.
          </SectionDescription>
        </SectionHeader>
        <SectionHeaderActions>{create}</SectionHeaderActions>
      </SectionHeaderRow>
      <Section id="sla-policies-table">
        <DataTable
          paginationComponent={DataTablePaginationSimple}
          columns={columns}
          data={policies}
          emptyState={
            <DataTableEmpty>
              <EmptyStateMedia>
                <Shield />
              </EmptyStateMedia>
              <EmptyStateTitle>No SLA policies</EmptyStateTitle>
              <EmptyStateDescription>
                Set a monthly availability target, then attach it to a status
                page to see each month as met or missed.
              </EmptyStateDescription>
              <EmptyStateActions>{create}</EmptyStateActions>
            </DataTableEmpty>
          }
        />
      </Section>
    </SectionGroup>
  );
}
