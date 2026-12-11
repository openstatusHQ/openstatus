"use client";

import { headerAssertion } from "@openstatus/assertions";
import { Text } from "@openstatus/ui/components/custom/text";
import { MONITOR_METHODS } from "@openstatus/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";

import {
  EmptyStateContainer,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { EmptyStateDescription } from "@/components/content/layout/empty-state";
import {
  Section,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormGeneral } from "@/components/forms/monitor/form-general";
import { useTRPC } from "@/lib/trpc/client";

import { searchParamsParsers } from "./search-params";

function safeHostname(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

// prefill from play tools (e.g. /play/cdn-checker): malformed params fall
// back to an empty form rather than erroring
function buildPrefill(params: {
  url: string | null;
  name: string | null;
  method: string | null;
  assertionHeaderKey: string | null;
  assertionHeaderCompare: string | null;
  assertionHeaderValue: string | null;
}): React.ComponentProps<typeof FormGeneral>["defaultValues"] {
  if (!params.url) return undefined;

  const assertion = headerAssertion.safeParse({
    type: "header",
    version: "v1",
    compare: params.assertionHeaderCompare ?? "eq",
    key: params.assertionHeaderKey,
    target: params.assertionHeaderValue,
  });

  const method = MONITOR_METHODS.find(
    (m) => m === params.method?.toUpperCase(),
  );

  return {
    active: true,
    name: params.name ?? safeHostname(params.url),
    type: "http",
    method: method ?? "GET",
    url: params.url,
    headers: [],
    body: "",
    assertions: assertion.success ? [assertion.data] : [],
    skipCheck: false,
    saveCheck: false,
  };
}

export default function Page() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [params] = useQueryStates(searchParamsParsers);

  const triggerCheckMutation = useMutation(
    trpc.checker.triggerChecker.mutationOptions({}),
  );

  const createMonitorMutation = useMutation(
    trpc.monitor.new.mutationOptions({
      onSuccess: (data) => {
        queryClient.invalidateQueries({
          queryKey: trpc.monitor.list.queryKey(),
        });
        if (data.active && data.jobType !== "heartbeat") {
          triggerCheckMutation.mutate({ id: data.id });
        }
        router.push(`/monitors/${data.id}/edit`);
      },
    }),
  );

  return (
    <SectionGroup>
      <Section id="create-monitor">
        <SectionHeader>
          <SectionTitle>Create Monitor</SectionTitle>
        </SectionHeader>
        <FormGeneral
          defaultValues={buildPrefill(params)}
          onSubmit={async (data) => {
            await createMonitorMutation.mutateAsync({
              name: data.name,
              jobType: data.type,
              url: data.url,
              method: data.method,
              headers: data.headers,
              body: data.body,
              active: data.active,
              assertions: data.assertions,
              grpcService: data.grpcService,
              grpcTls: data.grpcTls,
              saveCheck: data.saveCheck,
              skipCheck: data.skipCheck,
              heartbeatPeriod: data.heartbeatPeriod,
              heartbeatGrace: data.heartbeatGrace,
            });
          }}
        />
      </Section>
      <Section id="next-steps">
        <EmptyStateContainer>
          <EmptyStateTitle>Create and start customizing</EmptyStateTitle>
          <EmptyStateDescription>
            Change the <Text tone="foreground">periodicity</Text>, set up the{" "}
            <Text tone="foreground">regions</Text>,{" "}
            <Text tone="foreground">timeout</Text> or{" "}
            <Text tone="foreground">degraded</Text> duration and more...
          </EmptyStateDescription>
        </EmptyStateContainer>
      </Section>
    </SectionGroup>
  );
}
