"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import {
  EmptyStateDescription,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { EmptyStateContainer } from "@/components/content/layout/empty-state";
import {
  Section,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormGeneral } from "@/components/forms/status-page/form-general";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const [isPending, startTransition] = useTransition();
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refetch } = useQuery(trpc.page.list.queryOptions());
  const createStatusPageMutation = useMutation(
    trpc.page.new.mutationOptions({
      onSuccess: (data) => {
        refetch();
        queryClient.invalidateQueries({
          queryKey: trpc.workspace.usage.queryKey(),
        });
        startTransition(() => {
          router.push(`/status-pages/${data.id}/edit`);
        });
      },
    }),
  );

  return (
    <SectionGroup>
      <Section id="create-status-page">
        <SectionHeader>
          <SectionTitle>Create Status Page</SectionTitle>
        </SectionHeader>
        <FormGeneral
          disabled={isPending}
          onSubmit={async (values) => {
            await createStatusPageMutation.mutateAsync({
              title: values.title,
              slug: values.slug,
              icon: values.icon,
              description: values.description,
            });
          }}
        />
      </Section>
      <Section id="next-steps">
        <EmptyStateContainer>
          <EmptyStateTitle>Create and start customizing</EmptyStateTitle>
          <EmptyStateDescription>
            Connect your <Text tone="foreground">monitors</Text>, set up a{" "}
            <Text tone="foreground">custom domain</Text>,{" "}
            <Text tone="foreground">password protect</Text> it and more...
          </EmptyStateDescription>
        </EmptyStateContainer>
      </Section>
    </SectionGroup>
  );
}
