"use client";

import type { Limits } from "@openstatus/db/src/schema/plan/schema";
import { ExternalLink, Notification } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import NextLink from "next/link";
import { useQueryStates } from "nuqs";
import { useState } from "react";

import { Link } from "@/components/common/link/link";
import {
  ActionCardGroup,
  ActionOption,
} from "@/components/content/action-card";
import { FormFooterAction } from "@/components/content/form/fields";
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
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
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
            Pick where alerts go when a monitor fails or recovers.{" "}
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
        <ActionCardGroup cols="4">
          {Object.keys(config).map((notifier) => {
            const key = notifier as NotifierProvider;
            if (hiddenProviders.has(key)) return null;
            const { icon, label } = config[key];
            const locked = isPlanGated(key) && !workspace.limits[key];

            if (locked || limitReached) {
              return (
                <ActionOption
                  key={key}
                  icon={icon}
                  locked={locked}
                  onClick={() =>
                    setPaywall(locked ? key : "notification-channels")
                  }
                >
                  {label}
                </ActionOption>
              );
            }

            if (!searchParams.channel && key === "pagerduty") {
              const PAGERDUTY_URL = `https://app.pagerduty.com/install/integration?app_id=${process.env.NEXT_PUBLIC_PAGERDUTY_APP_ID}&redirect_url=${BASE_URL}/api/callback/pagerduty?workspace=${workspace.slug}&version=2`;
              return (
                <ActionOption key={key} icon={icon} href={PAGERDUTY_URL}>
                  {label}
                </ActionOption>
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
                <ActionOption icon={icon}>{label}</ActionOption>
              </FormSheetNotifier>
            );
          })}
        </ActionCardGroup>
        <Text size="sm" tone="muted">
          Missing a channel?{" "}
          <FormDialogSupportContact
            defaultValues={{
              type: "feature",
              message: "I'd like to get notified on: ",
            }}
          >
            <FormFooterAction>Contact us</FormFooterAction>
          </FormDialogSupportContact>
        </Text>
        <UpgradeDialog
          open={paywall !== null}
          onOpenChange={(open) => !open && setPaywall(null)}
          limit={paywall ?? undefined}
        />
      </Section>
    </SectionGroup>
  );
}
