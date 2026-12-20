"use client";

import type { Limits } from "@openstatus/db/src/schema/plan/schema";
import { ExternalLink, Notification } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import NextLink from "next/link";
import { useQueryStates } from "nuqs";
import { useState } from "react";

import { Link } from "@/components/common/link/link";
import {
  ActionCard,
  ActionCardDescription,
  ActionCardGroup,
  ActionCardHeader,
  ActionCardTitle,
  ActionCardButton,
  ActionCardIcon,
  ActionCardLock,
} from "@/components/content/action-card";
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
  SectionTitle,
} from "@/components/content/layout/section";
import { columns } from "@/components/data-table/notifications/columns";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormSheetNotifier } from "@/components/forms/notifications/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import {
  type NotifierProvider,
  config,
  hiddenProviders,
} from "@/data/notifications.client";
import { useTRPC } from "@/lib/trpc/client";

import { searchParamsParsers } from "./search-params";

// FIXME: WARNING we are using the `web` api url here
const BASE_URL =
  process.env.NODE_ENV === "development"
    ? "http://localhost:3000"
    : "https://www.openstatus.dev";

const planGated = [
  "pagerduty",
  "opsgenie",
  "grafana-oncall",
  "whatsapp",
] as const satisfies readonly (NotifierProvider & keyof Limits)[];

type PlanGatedProvider = (typeof planGated)[number];

function isPlanGated(
  provider: NotifierProvider,
): provider is PlanGatedProvider {
  return planGated.some((gated) => gated === provider);
}

// Spreads its props: `FormSheetTrigger asChild` hands the click handler to it.
function NotifierCard({
  provider,
  locked = false,
  ...props
}: Omit<React.ComponentProps<typeof ActionCard>, "className"> & {
  provider: NotifierProvider;
  /** The plan does not include this channel. */
  locked?: boolean;
}) {
  const { icon, label } = config[provider];
  return (
    <ActionCard fill {...props}>
      <ActionCardHeader>
        <Stack direction="row" align="center" gap="2">
          <ActionCardIcon>
            <Icon icon={icon} size="3" />
          </ActionCardIcon>
          <ActionCardTitle>{label}</ActionCardTitle>
          {locked ? <ActionCardLock /> : null}
        </Stack>
        <ActionCardDescription>
          Send notifications to {label}
        </ActionCardDescription>
      </ActionCardHeader>
    </ActionCard>
  );
}

export function Client() {
  const trpc = useTRPC();
  const { data: notifications, refetch } = useQuery(
    trpc.notification.list.queryOptions(),
  );
  const [searchParams] = useQueryStates(searchParamsParsers);
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const createNotifierMutation = useMutation(
    trpc.notification.new.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const [paywall, setPaywall] = useState<keyof Limits | null>(null);

  if (!notifications || !monitors || !workspace) return null;

  const limitReached =
    notifications.length >= workspace.limits["notification-channels"];

  return (
    <SectionGroup>
      <SectionHeader>
        <SectionTitle>Notifications</SectionTitle>
        <SectionDescription>
          Define your notifications to receive alerts when downtime occurs.
        </SectionDescription>
      </SectionHeader>
      <Section id="notifiers">
        <DataTable
          paginationComponent={DataTablePaginationSimple}
          columns={columns}
          data={notifications}
          emptyState={
            <DataTableEmpty>
              <EmptyStateMedia>
                <Notification />
              </EmptyStateMedia>
              <EmptyStateTitle>No notification channels yet</EmptyStateTitle>
              <EmptyStateDescription>
                A channel receives an alert when a monitor fails or recovers.
                Connect one below and attach it to your monitors.
              </EmptyStateDescription>
              <EmptyStateActions>
                <Button size="sm" asChild>
                  <NextLink href="#notifier-channels">
                    Choose a channel
                  </NextLink>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <NextLink
                    href="https://www.openstatus.dev/docs/reference/notification"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink />
                    Read the docs
                  </NextLink>
                </Button>
              </EmptyStateActions>
            </DataTableEmpty>
          }
        />
      </Section>
      <Section id="notifier-channels" scrollOffset="header">
        <SectionHeader>
          <SectionTitle>Create a new notifier</SectionTitle>
          <SectionDescription>
            Define your notifications to receive alerts when downtime occurs.{" "}
            <Link
              href="https://www.openstatus.dev/docs/reference/notification"
              rel="noreferrer"
              target="_blank"
            >
              Learn more
            </Link>
            .
          </SectionDescription>
        </SectionHeader>
        <ActionCardGroup cols="3">
          {Object.keys(config).map((notifier) => {
            const key = notifier as NotifierProvider;
            if (hiddenProviders.has(key)) return null;
            const locked = isPlanGated(key) && !workspace.limits[key];

            if (locked || limitReached) {
              return (
                <ActionCardButton
                  key={key}
                  onClick={() =>
                    setPaywall(locked ? key : "notification-channels")
                  }
                >
                  <NotifierCard provider={key} locked={locked} />
                </ActionCardButton>
              );
            }

            if (!searchParams.channel && key === "pagerduty") {
              const PAGERDUTY_URL = `https://app.pagerduty.com/install/integration?app_id=${process.env.NEXT_PUBLIC_PAGERDUTY_APP_ID}&redirect_url=${BASE_URL}/api/callback/pagerduty?workspace=${workspace.slug}&version=2`;
              return (
                <NextLink key={key} href={PAGERDUTY_URL}>
                  <NotifierCard provider={key} />
                </NextLink>
              );
            }

            return (
              <FormSheetNotifier
                key={notifier}
                provider={key}
                monitors={monitors}
                defaultOpen={searchParams.channel === key}
                onSubmit={async (values) => {
                  await createNotifierMutation.mutateAsync({
                    provider: key,
                    name: values.name,
                    data: { [key]: values.data },
                    monitors: values.monitors,
                  });
                }}
              >
                <NotifierCard provider={key} />
              </FormSheetNotifier>
            );
          })}
          <ActionCard dashed>
            <ActionCardHeader>
              <Stack direction="row" align="center" gap="2">
                <ActionCardIcon />
                <ActionCardTitle>
                  <Text tone="muted">Your notifier</Text>
                </ActionCardTitle>
              </Stack>
              <ActionCardDescription>
                Missing a channel?{" "}
                <Link href="mailto:ping@openstatus.dev">Contact us</Link>
              </ActionCardDescription>
            </ActionCardHeader>
          </ActionCard>
        </ActionCardGroup>
        <UpgradeDialog
          open={paywall !== null}
          onOpenChange={(open) => !open && setPaywall(null)}
          limit={paywall ?? undefined}
        />
      </Section>
    </SectionGroup>
  );
}
