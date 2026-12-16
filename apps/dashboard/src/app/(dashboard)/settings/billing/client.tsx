"use client";

import { TRIAL_DAYS } from "@openstatus/api/src/router/stripe/trial-config";
import { allPlans } from "@openstatus/db/src/schema/plan/config";
import type { Addons, Limits } from "@openstatus/db/src/schema/plan/schema";
import type { DowngradeGrace } from "@openstatus/services/workspace";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  BillingAddons,
  BillingAddonUnavailable,
} from "@/components/content/billing/addons";
import { BillingProgress } from "@/components/content/billing/progress";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardGroup,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { DataTable } from "@/components/data-table/billing/data-table";
import { UpgradeIntentDialog } from "@/components/dialogs/upgrade-intent";
import { describeDeletedLater, describeSwitchedOff } from "@/lib/downgrade";
import { formatDate } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

import { searchParamsParsers } from "./search-params";

const ADDON_ORDER = [
  "email-domain-protection",
  "ip-restriction",
  "white-label",
  "custom-theme",
  "status-pages",
  "monitors",
  "sso",
] satisfies (keyof Addons)[];

function calculateTotalRequests(limits: Limits) {
  const monitors = limits.monitors;
  const maxRegions = limits["max-regions"];
  const periodicity = limits.periodicity;

  if (periodicity.includes("30s")) {
    return monitors * maxRegions * 2 * 60 * 24 * 30;
  }

  if (periodicity.includes("1m")) {
    return monitors * maxRegions * 60 * 24 * 30;
  }

  if (periodicity.includes("5m")) {
    return monitors * maxRegions * 12 * 24 * 30;
  }

  if (periodicity.includes("10m")) {
    return monitors * maxRegions * 6 * 24 * 30;
  }

  if (periodicity.includes("30m")) {
    return monitors * maxRegions * 2 * 24 * 30;
  }

  if (periodicity.includes("1h")) {
    return monitors * maxRegions * 24 * 30;
  }

  return 0;
}

const MAX_PAID_POLLS = 60;

function RestoreCard({ downgrade }: { downgrade: DowngradeGrace }) {
  const { daysLeft, trimAt } = downgrade;
  const switchedOff = describeSwitchedOff(downgrade.switchedOff);
  const deletedLater = describeDeletedLater(downgrade.deletedLater);

  return (
    <FormCard id="restore">
      <FormCardHeader>
        <FormCardTitle>Restore your workspace</FormCardTitle>
        <FormCardDescription>
          <Text tone="foreground" weight="medium">
            {daysLeft}
          </Text>{" "}
          {daysLeft === 1 ? "day" : "days"} left. Subscribe again by{" "}
          {formatDate(trimAt)} and everything your new plan includes comes back.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        <Stack gap="2">
          {switchedOff ? (
            <Text as="div" size="sm" tone="muted">
              <Text tone="foreground" weight="medium">
                Switched off:
              </Text>{" "}
              {switchedOff}
            </Text>
          ) : null}
          {deletedLater ? (
            <Text as="div" size="sm" tone="muted">
              <Text tone="foreground" weight="medium">
                Removed on {formatDate(trimAt)}:
              </Text>{" "}
              {deletedLater}
            </Text>
          ) : null}
        </Stack>
      </FormCardContent>
      <FormCardFooter>
        <FormCardFooterInfo>
          The restore runs on its own once you subscribe.
        </FormCardFooterInfo>
        <Button size="sm" asChild>
          <NextLink href="#plans">Choose a plan</NextLink>
        </Button>
      </FormCardFooter>
    </FormCard>
  );
}

export function Client() {
  const trpc = useTRPC();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const queryClient = useQueryClient();
  const [{ success, setup, trial, highlight }, setSearchParams] =
    useQueryStates(searchParamsParsers);
  // Captured on mount: the toast clears the param before a slow webhook lands.
  const [justPaid] = useState(Boolean(success));
  const { data: workspace } = useQuery({
    ...trpc.workspace.get.queryOptions(),
    // The webhook can land after the redirect; until it does, someone who just
    // paid would still be told to restore their workspace.
    // Capped, as anyone can open `?success=true`.
    refetchInterval: ({ state: { data, dataUpdateCount } }) =>
      justPaid && data?.plan === "free" && dataUpdateCount < MAX_PAID_POLLS
        ? 2_000
        : false,
  });
  // Captured on mount: the toasts clear the params while the dialog is open.
  const [askIntent, setAskIntent] = useState(Boolean(success || trial));
  const [startedTrial] = useState(Boolean(trial));
  const { data: hasIntent } = useQuery({
    ...trpc.feedback.hasSubmitted.queryOptions({ source: "upgrade-intent" }),
    enabled: askIntent,
  });
  const [currency] = useCookieState("x-currency", "USD");
  const trialCheckoutMutation = useMutation(
    trpc.stripeRouter.getCheckoutSession.mutationOptions({
      onSuccess: (data) => {
        if (data?.type === "checkout" && data.session.url) {
          window.location.assign(data.session.url);
        }
      },
      onError: (error) => toast.error(error.message),
    }),
  );
  const { data: usage } = useQuery(trpc.workspace.usage.queryOptions());
  const paymentMethodSetupMutation = useMutation(
    trpc.stripeRouter.getPaymentMethodSetupSession.mutationOptions({
      onSuccess: (url) => {
        if (url) window.location.assign(url);
      },
      onError: (error) => toast.error(error.message),
    }),
  );
  const customerPortalMutation = useMutation(
    trpc.stripeRouter.getUserCustomerPortal.mutationOptions({
      onSuccess: (url) => {
        if (!url) return;
        router.push(url);
      },
    }),
  );
  const { data: httpWorkspace30d } = useQuery({
    ...trpc.tinybird.workspace30d.queryOptions({
      type: "http",
    }),
    enabled: !!workspace,
  });

  const { data: tcpWorkspace30d } = useQuery({
    ...trpc.tinybird.workspace30d.queryOptions({
      type: "tcp",
    }),
    enabled: !!workspace,
  });

  useEffect(() => {
    if (success) {
      setTimeout(() => {
        toast.success("Billing information updated", {
          duration: 5_000,
          onAutoClose: () => setSearchParams({ success: null }),
          onDismiss: () => setSearchParams({ success: null }),
        });
      }, 500);
    }
  }, [success, setSearchParams]);

  useEffect(() => {
    if (!trial) return;
    let cancelled = false;
    queryClient.invalidateQueries({
      queryKey: trpc.stripeRouter.getBillingInterval.queryKey(),
    });
    // The webhook can land after the redirect, and anyone can open
    // `?trial=true`, so only toast once the workspace is actually trialing.
    (async () => {
      for (let attempt = 0; attempt < 5 && !cancelled; attempt++) {
        const ws = await queryClient.fetchQuery({
          ...trpc.workspace.get.queryOptions(),
          staleTime: 0,
        });
        if (cancelled) return;
        if (ws.trialDaysLeft !== null) {
          toast.success(`Your ${TRIAL_DAYS}-day Starter trial has started`, {
            duration: 5_000,
            onAutoClose: () => setSearchParams({ trial: null }),
            onDismiss: () => setSearchParams({ trial: null }),
          });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      if (cancelled) return;
      // Webhook still pending: confirm checkout without claiming the trial.
      toast.success("Checkout complete", {
        description: "Your trial starts as soon as Stripe confirms it.",
        duration: 5_000,
        onAutoClose: () => setSearchParams({ trial: null }),
        onDismiss: () => setSearchParams({ trial: null }),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [trial, setSearchParams, queryClient, trpc]);

  useEffect(() => {
    if (setup) {
      queryClient.invalidateQueries({
        queryKey: trpc.workspace.get.queryKey(),
      });
      setTimeout(() => {
        toast.success("Payment method added", {
          description: "Your plan continues after the trial.",
          duration: 5_000,
          onAutoClose: () => setSearchParams({ setup: null }),
          onDismiss: () => setSearchParams({ setup: null }),
        });
      }, 500);
    }
  }, [setup, setSearchParams, queryClient, trpc]);

  const totalRequests = useMemo(() => {
    const httpRequests = httpWorkspace30d?.data?.reduce(
      (acc, curr) => acc + curr.count,
      0,
    );
    const tcpRequests = tcpWorkspace30d?.data?.reduce(
      (acc, curr) => acc + curr.count,
      0,
    );
    return (httpRequests ?? 0) + (tcpRequests ?? 0);
  }, [httpWorkspace30d, tcpWorkspace30d]);

  if (!workspace) return null;

  const planAddons = allPlans[workspace.plan].addons;
  const trialDaysLeft = workspace.trialDaysLeft;

  return (
    <SectionGroup>
      <UpgradeIntentDialog
        open={askIntent && hasIntent === false}
        onOpenChange={setAskIntent}
        trial={startedTrial}
      />
      <Section id="billing">
        <SectionHeader>
          <SectionTitle>Billing</SectionTitle>
          <SectionDescription>
            Manage your billing information and payment methods.
          </SectionDescription>
        </SectionHeader>
        <FormCardGroup>
          {workspace?.trial.eligible ? (
            <FormCard id="start-trial">
              <FormCardHeader>
                <FormCardTitle>
                  Try Starter free for {TRIAL_DAYS} days
                </FormCardTitle>
                <FormCardDescription>
                  1 min checks, more monitors, custom domain, Slack and on-call
                  integrations.
                </FormCardDescription>
              </FormCardHeader>
              <FormCardFooter>
                <FormCardFooterInfo>
                  <Text tone="foreground" weight="medium">
                    No credit card needed.
                  </Text>{" "}
                  The workspace returns to Hobby after {TRIAL_DAYS} days unless
                  you add a card.
                </FormCardFooterInfo>
                <Button
                  size="sm"
                  onClick={() =>
                    trialCheckoutMutation.mutate({
                      trial: true,
                      plan: "starter",
                      interval: "monthly",
                      surface: "billing",
                      currency: currency || "USD",
                      workspaceSlug: workspace.slug,
                      successUrl: `${window.location.origin}/settings/billing?trial=true`,
                      cancelUrl: `${window.location.origin}/settings/billing`,
                    })
                  }
                  disabled={trialCheckoutMutation.isPending}
                >
                  {trialCheckoutMutation.isPending
                    ? "Loading..."
                    : "Start trial"}
                </Button>
              </FormCardFooter>
            </FormCard>
          ) : null}
          {workspace.trialEndsAt && trialDaysLeft ? (
            <FormCard id="trial">
              <FormCardHeader>
                <FormCardTitle>Starter trial</FormCardTitle>
                <FormCardDescription>
                  <Text tone="foreground" weight="medium">
                    {trialDaysLeft}
                  </Text>{" "}
                  {trialDaysLeft === 1 ? "day" : "days"} left. Your trial ends
                  on {formatDate(workspace.trialEndsAt)}.
                </FormCardDescription>
              </FormCardHeader>
              <FormCardFooter>
                <FormCardFooterInfo>
                  Add a payment method to keep Starter, or move to the free plan
                  after the trial.
                </FormCardFooterInfo>
                <Button
                  size="sm"
                  onClick={() =>
                    paymentMethodSetupMutation.mutate({
                      workspaceSlug: workspace.slug,
                      successUrl: `${window.location.origin}/settings/billing?setup=true`,
                      cancelUrl: `${window.location.origin}/settings/billing`,
                    })
                  }
                  disabled={paymentMethodSetupMutation.isPending}
                >
                  {paymentMethodSetupMutation.isPending
                    ? "Loading..."
                    : "Add payment method"}
                </Button>
              </FormCardFooter>
            </FormCard>
          ) : null}
          {workspace.downgrade ? (
            <RestoreCard downgrade={workspace.downgrade} />
          ) : null}
          <FormCard id="usage">
            <FormCardHeader>
              <FormCardTitle>Usage</FormCardTitle>
              <FormCardDescription>
                Overview of your current usage, limits and addons.
              </FormCardDescription>
            </FormCardHeader>
            <FormCardContent>
              <Stack gap="2">
                <BillingProgress
                  label="Monitors"
                  value={usage?.monitors ?? 0}
                  max={workspace.limits.monitors}
                />
                <BillingProgress
                  label="Status Pages"
                  value={usage?.pages ?? 0}
                  max={workspace.limits["status-pages"]}
                />
                <BillingProgress
                  label="Page Components"
                  value={usage?.pageComponents ?? 0}
                  max={workspace.limits["page-components"]}
                />
                <BillingProgress
                  label="Notifications"
                  value={usage?.notifications ?? 0}
                  max={workspace.limits["notification-channels"]}
                />
                <BillingProgress
                  label="Total requests in the last 30 days"
                  value={totalRequests}
                  max={calculateTotalRequests(workspace.limits)}
                />
              </Stack>
            </FormCardContent>
            <FormCardSeparator />
            <FormCardContent id="add-ons" anchor>
              <Stack gap="4">
                <FormCardHeader nested>
                  <FormCardTitle>Add-ons</FormCardTitle>
                  <FormCardDescription>
                    Extend your limits with additional features.
                  </FormCardDescription>
                </FormCardHeader>
                <Stack gap="2">
                  {ADDON_ORDER.map((addon) => {
                    const config = planAddons[addon];
                    return config ? (
                      <BillingAddons
                        key={addon}
                        label={config.title}
                        description={config.description}
                        addon={addon}
                        workspace={workspace}
                      />
                    ) : (
                      <BillingAddonUnavailable
                        key={addon}
                        addon={addon}
                        plan={workspace.plan}
                      />
                    );
                  })}
                </Stack>
              </Stack>
            </FormCardContent>
            <FormCardFooter>
              <FormCardFooterInfo>
                Access your <Text weight="medium">billing information</Text>,{" "}
                <Text weight="medium">invoices</Text> and{" "}
                <Text weight="medium">payment methods</Text> via Stripe.
              </FormCardFooterInfo>
              <Button
                size="sm"
                onClick={() => {
                  startTransition(async () => {
                    await customerPortalMutation.mutateAsync({
                      workspaceSlug: workspace.slug,
                      returnUrl: `${window.location.origin}/settings/billing`,
                    });
                  });
                }}
                disabled={isPending}
              >
                {isPending ? "Loading..." : "Customer Portal"}
              </Button>
            </FormCardFooter>
          </FormCard>
          <FormCard id="plans">
            <FormCardHeader>
              <FormCardTitle>Plans</FormCardTitle>
              <FormCardDescription>
                Choose a plan that fits your needs.
              </FormCardDescription>
            </FormCardHeader>
            <FormCardSeparator />
            <FormCardContent last>
              <DataTable highlight={highlight} />
            </FormCardContent>
          </FormCard>
        </FormCardGroup>
      </Section>
    </SectionGroup>
  );
}
