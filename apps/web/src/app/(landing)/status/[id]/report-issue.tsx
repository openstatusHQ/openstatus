"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { buildSections } from "@/app/(landing)/status/external-service-components";
import {
  StatusReportActions,
  StatusReportBox,
  StatusReportSelectTrigger,
} from "@/components/content/status/service";
import { useTRPC } from "@/lib/trpc/client";

const WHOLE_SERVICE = "all";

export function ReportIssue({
  slug,
  name,
  days,
  componentSlug,
  allowComponentSelect,
}: {
  slug: string;
  name: string;
  days?: number;
  componentSlug?: string;
  allowComponentSelect?: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string>(WHOLE_SERVICE);
  const mutation = useMutation(
    trpc.externalService.report.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.externalService.reports.queryKey({ slug }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.externalService.detail.queryKey({ slug }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.externalService.component.queryKey({
            serviceSlug: slug,
          }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.externalService.grid.queryKey(),
        });
      },
    }),
  );

  const components = useQuery(
    trpc.externalService.components.queryOptions(
      { slug, days },
      { enabled: Boolean(allowComponentSelect) },
    ),
  );
  const componentOptions =
    allowComponentSelect && components.data?.supported
      ? components.data.components
      : [];
  const sections = buildSections(componentOptions);

  if (mutation.isSuccess) {
    return (
      <StatusReportBox>
        <Text as="p" tone="muted" size="sm" role="status">
          {mutation.data.alreadyReported
            ? "You've already reported this recently. Thanks!"
            : `Thanks! Your report for ${name} was recorded.`}
        </Text>
      </StatusReportBox>
    );
  }

  const onClick = () => {
    const component =
      componentSlug ?? (selected === WHOLE_SERVICE ? undefined : selected);
    mutation.mutate({ slug, componentSlug: component });
  };

  return (
    <StatusReportBox>
      <Text as="div" size="sm">
        <Text as="p" weight="medium">
          Seeing problems with {name}?
        </Text>
        <Text as="p" tone="muted">
          Report it so other users know. We'll flag it when enough people do.
        </Text>
      </Text>
      <StatusReportActions>
        {componentOptions.length > 0 ? (
          <Select value={selected} onValueChange={setSelected}>
            <StatusReportSelectTrigger>
              <SelectValue placeholder="Which area? (optional)" />
            </StatusReportSelectTrigger>
            <SelectContent>
              <SelectItem value={WHOLE_SERVICE}>Whole service</SelectItem>
              {sections.length === 1 && sections[0].name === null
                ? sections[0].components.map((c) => (
                    <SelectItem key={c.slug} value={c.slug}>
                      {c.name}
                    </SelectItem>
                  ))
                : sections.map((section) => (
                    <SelectGroup key={section.key}>
                      <SelectLabel>{section.name ?? "Other"}</SelectLabel>
                      {section.components.map((c) => (
                        <SelectItem key={c.slug} value={c.slug}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
            </SelectContent>
          </Select>
        ) : null}
        <Button
          variant="default"
          disabled={mutation.isPending}
          onClick={onClick}
        >
          {mutation.isPending ? "Reporting…" : "Report a problem"}
        </Button>
      </StatusReportActions>
    </StatusReportBox>
  );
}
