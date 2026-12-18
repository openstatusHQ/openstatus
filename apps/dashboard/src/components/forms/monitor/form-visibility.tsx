"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Switch } from "@openstatus/ui/components/ui/switch";
import NextLink from "next/link";

import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { ReadOnlyLabel } from "@/components/content/form/monitor";
import {
  formatMonitorVisibility,
  useMonitorVisibility,
} from "@/hooks/use-monitor-visibility";

// Read-only: visibility moved to the page component, so the same monitor can
// be public on one status page and private on another.
export function FormVisibility({ monitorId }: { monitorId: number }) {
  const visibility = useMonitorVisibility(monitorId);
  return (
    <FormCard id="visibility">
      <FormCardHeader>
        <FormCardTitle>Visibility</FormCardTitle>
        <FormCardDescription>
          Visibility is now set per status page component.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        <Stack direction="row" align="center" justify="between" gap="4">
          <Stack gap="0.5">
            <ReadOnlyLabel htmlFor="monitor-visibility">
              Allow public access
            </ReadOnlyLabel>
            <Text as="p" size="sm" tone="muted">
              A monitor can be attached to several status pages, so you now
              choose on each page whether its stats are public. Use the
              visibility toggle next to the component under{" "}
              <Link href="/status-pages/_/components">
                Status pages &gt; Components
              </Link>
              .
            </Text>
          </Stack>
          <Stack direction="row" align="center" gap="2" shrink={false}>
            <Text size="sm" tone="muted">
              {formatMonitorVisibility(visibility)}
            </Text>
            <Switch
              id="monitor-visibility"
              checked={(visibility?.publicPages ?? 0) > 0}
              disabled
            />
          </Stack>
        </Stack>
      </FormCardContent>
      <FormCardFooter>
        <FormCardFooterInfo>
          Read the{" "}
          <Link href="https://www.openstatus.dev/changelog/page-component-visibility">
            changelog
          </Link>{" "}
          or the{" "}
          <Link href="https://www.openstatus.dev/docs/reference/page-components#visibility">
            page components docs
          </Link>
          .
        </FormCardFooterInfo>
        <Button size="sm" variant="outline" asChild>
          <NextLink href="/status-pages">Go to status pages</NextLink>
        </Button>
      </FormCardFooter>
    </FormCard>
  );
}
