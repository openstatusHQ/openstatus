"use client";

import { useQuery } from "@tanstack/react-query";

import { ExternalServiceComponents } from "@/app/(landing)/status/external-service-components";
import { StatusSection } from "@/components/content/status/directory";
import { useTRPC } from "@/lib/trpc/client";

export function ServiceComponents({
  slug,
  days,
}: {
  slug: string;
  serviceName: string;
  days: number;
}) {
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.externalService.components.queryOptions({
      slug,
      days,
    }),
  );

  if (!data?.supported || data.components.length === 0) return null;

  return (
    <StatusSection
      id="components"
      title="Components"
      count={String(data.components.length)}
      aside="Issues first"
    >
      <ExternalServiceComponents
        components={data.components}
        days={days}
        hrefBase={`/status/${slug}`}
      />
    </StatusSection>
  );
}
