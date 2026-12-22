"use client";

import { ENVIRONMENT_VARIABLE_MAX } from "@openstatus/db/src/schema/environment_variables/constants";
import { Api, ExternalLink } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";

import { CreateButton } from "@/components/common/button/create";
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
import { columns } from "@/components/data-table/environment-variables/columns";
import { FormSheetEnvironmentVariable } from "@/components/forms/environment-variable/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

const DOCS_URL =
  "https://www.openstatus.dev/docs/reference/environment-variables/";

export function Client() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: variables } = useQuery(
    trpc.environmentVariable.list.queryOptions(),
  );
  const createMutation = useMutation(
    trpc.environmentVariable.create.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({
          queryKey: trpc.environmentVariable.list.queryKey(),
        });
      },
    }),
  );

  if (!variables) return null;

  const takenKeys = variables.map((v) => v.key);
  const limitReached = variables.length >= ENVIRONMENT_VARIABLE_MAX;

  const createSheet = (trigger: React.ReactNode) => (
    <FormSheetEnvironmentVariable
      takenKeys={takenKeys}
      onSubmit={async (values) => {
        await createMutation.mutateAsync(values);
      }}
    >
      {trigger}
    </FormSheetEnvironmentVariable>
  );

  return (
    <SectionGroup>
      <SectionHeaderRow>
        <SectionHeader>
          <SectionTitle>Environment variables</SectionTitle>
          <SectionDescription>
            Store a value once and reference it as {"{{KEY}}"} in a
            monitor&apos;s URL, headers or body. Up to{" "}
            {ENVIRONMENT_VARIABLE_MAX} per workspace.
          </SectionDescription>
        </SectionHeader>
        <SectionHeaderActions>
          {createSheet(
            <CreateButton disabled={limitReached}>
              Create variable
            </CreateButton>,
          )}
        </SectionHeaderActions>
      </SectionHeaderRow>
      <Section id="environment-variables-table">
        <DataTable
          paginationComponent={DataTablePaginationSimple}
          columns={columns}
          data={variables}
          emptyState={
            <DataTableEmpty>
              <EmptyStateMedia>
                <Api />
              </EmptyStateMedia>
              <EmptyStateTitle>No environment variables</EmptyStateTitle>
              <EmptyStateDescription>
                Keep a base URL or a token in one place. Monitors that reference
                it pick up a new value on their next run.
              </EmptyStateDescription>
              <EmptyStateActions>
                {createSheet(<Button size="sm">Create variable</Button>)}
                <Button size="sm" variant="outline" asChild>
                  <NextLink href={DOCS_URL} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    Read the docs
                  </NextLink>
                </Button>
              </EmptyStateActions>
            </DataTableEmpty>
          }
        />
      </Section>
    </SectionGroup>
  );
}
