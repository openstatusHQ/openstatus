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
import { useState } from "react";

import { buildSections } from "@/app/(landing)/status/external-service-components";
import {
  StatusReportActions,
  StatusReportBox,
  StatusReportSelectTrigger,
} from "@/components/content/status/service";
import { api } from "@/trpc/rq-client";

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
  const utils = api.useUtils();
  const [selected, setSelected] = useState<string>(WHOLE_SERVICE);
  const mutation = api.externalService.report.useMutation({
    onSuccess: () => {
      utils.externalService.reports.invalidate({ slug });
      utils.externalService.detail.invalidate({ slug });
      utils.externalService.component.invalidate({ serviceSlug: slug });
      utils.externalService.grid.invalidate();
    },
  });

  const components = api.externalService.components.useQuery(
    { slug, days },
    { enabled: Boolean(allowComponentSelect) },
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
