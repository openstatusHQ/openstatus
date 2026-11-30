"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormComponentsUpdate } from "@/components/forms/components/update";
import { useTRPC } from "@/lib/trpc/client";

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const { data: statusPage } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );

  if (!statusPage) return null;

  return (
    <SectionGroup>
      <Section id="components-header">
        <SectionHeader>
          <SectionTitle>{statusPage.title}</SectionTitle>
          <SectionDescription>
            Configure your page components.
          </SectionDescription>
        </SectionHeader>
        <FormComponentsUpdate />
      </Section>
    </SectionGroup>
  );
}
