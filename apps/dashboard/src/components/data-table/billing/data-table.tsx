"use client";

import {
  TRIAL_DAYS,
  type TrialSurface,
} from "@openstatus/api/src/router/stripe/trial-config";
import type { WorkspacePlan } from "@openstatus/db/src/schema";
import type {
  Addons,
  BillingInterval,
  Limits,
} from "@openstatus/db/src/schema/plan/schema";
import {
  getAddonPackSize,
  getAddonPriceConfig,
  getPlansForLimit,
  getPriceConfig,
} from "@openstatus/db/src/schema/plan/utils";
import { Check } from "@openstatus/icons";
import { regionDict } from "@openstatus/regions";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import { TableBody, TableRow } from "@openstatus/ui/components/ui/table";
import { TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  PricingTable,
  PricingTableCaption,
  PricingTableFeatureCell,
  PricingTableFeatureHead,
  PricingTableGroupRow,
  PricingTableGroupTrigger,
  PricingTableHeader,
  PricingTableHeaderRow,
  PricingTablePinnedRow,
  PricingTablePlanHead,
  PricingTablePlanNote,
  PricingTablePlanSummary,
  PricingTableRoot,
  PricingTableTabBadge,
  PricingTableTabs,
  PricingTableValueCell,
  PricingTableValueNone,
} from "@/components/content/billing/pricing-table";
import { config as featureGroups, planOrder, plans } from "@/data/plans";
import { useTRPC } from "@/lib/trpc/client";

const BASE_URL =
  process.env.NODE_ENV === "production"
    ? "https://app.openstatus.dev"
    : "http://localhost:3001";

function getPeriodSuffix(interval: BillingInterval) {
  return interval === "yearly" ? "/yr." : "/mo.";
}

function getQuantitySuffix(addon: keyof Addons, interval: BillingInterval) {
  const packSize = getAddonPackSize(addon);
  const period = getPeriodSuffix(interval);
  return packSize > 1 ? `${period}/${packSize}` : `${period}/each`;
}

type Plan = (typeof plans)[WorkspacePlan];
type PlanChange = {
  id: WorkspacePlan;
  kind: "upgrade" | "downgrade" | "interval";
};
type Feature = (typeof featureGroups)[string]["features"][number];

const allFeatures = Object.values(featureGroups).flatMap(
  ({ features }) => features,
);

function FeatureValue({
  plan,
  feature,
  currency,
  interval,
  gcpEnabled,
}: {
  plan: Plan;
  feature: Feature;
  currency: string | undefined;
  interval: BillingInterval;
  gcpEnabled: boolean;
}) {
  const limitValue = plan.limits[feature.value];

  if (feature.value in plan.addons) {
    const addon = feature.value as keyof Addons;
    const price = getAddonPriceConfig(plan.id, addon, currency, interval);
    if (!price) return null;

    const isNumber = typeof limitValue === "number";
    return (
      <Text as="div">
        <Text>
          {isNumber ? new Intl.NumberFormat("us").format(limitValue) : null}
        </Text>
        <Text>
          <Text tone="muted">{isNumber ? " + " : ""}</Text>
          <Text>
            {new Intl.NumberFormat(price.locale, {
              style: "currency",
              currency: price.currency,
            }).format(price.value)}
            {isNumber
              ? getQuantitySuffix(addon, interval)
              : getPeriodSuffix(interval)}
          </Text>
        </Text>
      </Text>
    );
  }
  if (typeof limitValue === "boolean") {
    return limitValue ? (
      <Icon icon={Check} size="4" tone="foreground" />
    ) : (
      <PricingTableValueNone />
    );
  }
  if (feature.value === "uptime-history") {
    const months = plan.limits["uptime-history"];
    return months > 0 ? `${months} months` : <PricingTableValueNone />;
  }
  if (feature.value === "max-regions" && typeof limitValue === "number") {
    const visibleRegionsCount = Array.isArray(plan.limits.regions)
      ? plan.limits.regions.filter(
          (r) =>
            gcpEnabled ||
            regionDict[r as keyof typeof regionDict]?.provider !== "gcp",
        ).length
      : limitValue;
    return new Intl.NumberFormat("us").format(
      Math.min(limitValue, visibleRegionsCount),
    );
  }
  if (typeof limitValue === "number") {
    return new Intl.NumberFormat("us").format(limitValue);
  }
  if (feature.value === "regions" && Array.isArray(limitValue)) {
    return limitValue.filter(
      (r) =>
        gcpEnabled ||
        regionDict[r as keyof typeof regionDict]?.provider !== "gcp",
    ).length;
  }
  if (Array.isArray(limitValue)) return limitValue[0] ?? null;
  return limitValue ?? null;
}

function FeatureCells({
  feature,
  plans: columns,
  recommended,
  currency,
  interval,
  gcpEnabled,
}: {
  feature: Feature;
  plans: Plan[];
  recommended?: WorkspacePlan;
  currency: string | undefined;
  interval: BillingInterval;
  gcpEnabled: boolean;
}) {
  return (
    <>
      <PricingTableFeatureCell>
        {feature.label}{" "}
        {feature.badge ? (
          <Badge variant="outline">{feature.badge}</Badge>
        ) : null}
      </PricingTableFeatureCell>
      {columns.map((plan) => (
        <PricingTableValueCell
          key={plan.id}
          recommended={plan.id === recommended}
        >
          <FeatureValue
            plan={plan}
            feature={feature}
            currency={currency}
            interval={interval}
            gcpEnabled={gcpEnabled}
          />
          {feature.monthly ? "/mo." : ""}
        </PricingTableValueCell>
      ))}
    </>
  );
}

function ConfirmPlanChangeDialog({
  change,
  currentPlan,
  interval,
  currency,
  isTrialing,
  onOpenChange,
  onConfirm,
}: {
  change: PlanChange | null;
  currentPlan: WorkspacePlan;
  interval: BillingInterval;
  currency: string;
  isTrialing: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (id: WorkspacePlan) => void;
}) {
  // Keep the last change while the dialog animates out.
  const [last, setLast] = useState(change);
  if (change && change !== last) setLast(change);
  const shown = change ?? last;
  if (!shown) return null;

  const target = plans[shown.id];
  const price = getPriceConfig(shown.id, currency, interval);
  const formatted = `${new Intl.NumberFormat(price.locale, {
    style: "currency",
    currency: price.currency,
  }).format(price.value)}${interval === "yearly" ? "/year" : "/month"}`;

  const title =
    shown.kind === "interval"
      ? `Switch to ${interval} billing?`
      : shown.kind === "upgrade"
        ? `Upgrade to ${target.title}?`
        : `Downgrade to ${target.title}?`;
  const description = isTrialing
    ? `Your trial ends now and your card is charged ${formatted} today.`
    : shown.kind === "downgrade"
      ? `You move to ${target.title} at ${formatted} right away and lose the higher limits of ${plans[currentPlan].title}. The unused time is credited to your next invoice.`
      : `Your subscription changes to ${target.title} at ${formatted} right away. The difference is prorated on your next invoice.`;
  const action =
    shown.kind === "interval"
      ? `Switch to ${interval}`
      : shown.kind === "upgrade"
        ? "Upgrade"
        : "Downgrade";

  return (
    <AlertDialog open={change !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(shown.id)}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DataTable({
  restrictTo,
  surface = "plan_table",
  highlight,
  collapsed = false,
  fill,
}: {
  restrictTo?: WorkspacePlan[];
  surface?: TrialSurface;
  /** Limit whose row is pinned under the plan header. */
  highlight?: string | null;
  /** Start with only the highlighted (or first) group expanded. */
  collapsed?: boolean;
  /** Take the remaining height of a flex column and scroll inside it. */
  fill?: boolean;
}) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [confirm, setConfirm] = useState<PlanChange | null>(null);
  const [currency] = useCookieState("x-currency", "USD");
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const intervalQuery = useQuery(
    trpc.stripeRouter.getBillingInterval.queryOptions(),
  );
  const currentInterval = intervalQuery.data;
  const canTrial = workspace?.trial.eligible === true;

  const checkoutSessionMutation = useMutation(
    trpc.stripeRouter.getCheckoutSession.mutationOptions({
      onSuccess: async (data) => {
        if (!data) return;

        // An existing subscriber has the plan swapped on the subscription they
        // already have, so there is no checkout to redirect to — only the
        // refreshed workspace to pick up.
        if (data.type === "updated") {
          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: trpc.workspace.get.queryKey(),
            }),
            queryClient.invalidateQueries({
              queryKey: trpc.stripeRouter.getBillingInterval.queryKey(),
            }),
          ]);
          toast.success("Your plan has been updated");
          return;
        }

        if (data.session.url) window.location.assign(data.session.url);
      },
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

  // Which button is in flight, derived from the running mutation.
  const pendingPlan: WorkspacePlan | null = checkoutSessionMutation.isPending
    ? checkoutSessionMutation.variables.plan
    : customerPortalMutation.isPending
      ? "free"
      : null;

  if (!workspace) return null;

  const gcpEnabled = workspace.features.includes("gcp-regions");
  const isTrialing = workspace.trialDaysLeft !== null;
  const filteredPlans = Object.values(plans).filter((plan) =>
    restrictTo ? restrictTo.includes(plan.id) : true,
  );
  const pinned = allFeatures.find((feature) => feature.value === highlight);
  // Some limits have no row but still decide the plan.
  const upgrades =
    highlight && highlight in workspace.limits
      ? getPlansForLimit(workspace.plan, highlight as keyof Limits)
      : planOrder.slice(planOrder.indexOf(workspace.plan) + 1);
  const recommended = upgrades.find((id) =>
    filteredPlans.some((plan) => plan.id === id),
  );
  const defaultOpenGroup = pinned
    ? Object.entries(featureGroups).find(([, group]) =>
        group.features.includes(pinned),
      )?.[0]
    : Object.keys(featureGroups)[0];

  // A paid workspace has its subscription re-priced in place, with no Stripe
  // checkout in between to confirm the charge.
  const isPaidWorkspace = workspace.plan !== "free";

  function choosePlan(id: WorkspacePlan, trial = false) {
    if (!workspace) return;
    startTransition(async () => {
      try {
        if (trial) {
          await checkoutSessionMutation.mutateAsync({
            trial: true,
            plan: "starter",
            interval: "monthly",
            surface,
            currency: currency || "USD",
            workspaceSlug: workspace.slug,
            successUrl: `${BASE_URL}/settings/billing?trial=true`,
            cancelUrl: `${BASE_URL}/settings/billing`,
          });
          return;
        }
        if (id === "free") {
          await customerPortalMutation.mutateAsync({
            workspaceSlug: workspace.slug,
            returnUrl: `${BASE_URL}/settings/billing`,
          });
          return;
        }
        await checkoutSessionMutation.mutateAsync({
          currency: currency || "USD",
          plan: id,
          interval,
          workspaceSlug: workspace.slug,
          successUrl: `${BASE_URL}/settings/billing?success=true`,
          cancelUrl: `${BASE_URL}/settings/billing`,
        });
      } catch (error) {
        toast.error(
          isTRPCClientError(error)
            ? error.message
            : "Failed to update your plan",
        );
      }
    });
  }

  return (
    <PricingTableRoot fill={fill}>
      <PricingTableTabs
        value={interval}
        onValueChange={(v) => setInterval(v as BillingInterval)}
      >
        <TabsList>
          <TabsTrigger value="monthly">Monthly</TabsTrigger>
          <TabsTrigger value="yearly">
            Yearly <PricingTableTabBadge>2 months free</PricingTableTabBadge>
          </TabsTrigger>
        </TabsList>
      </PricingTableTabs>
      <PricingTable>
        <PricingTableCaption>
          {isTrialing
            ? "Upgrading ends your trial and charges your card today."
            : canTrial &&
                interval === "monthly" &&
                filteredPlans.some(({ id }) => id === "starter")
              ? `Starter can be tried free for ${TRIAL_DAYS} days, no credit card needed.`
              : "A list to compare the different features by plan."}
        </PricingTableCaption>
        <PricingTableHeader>
          <PricingTableHeaderRow>
            <PricingTableFeatureHead>
              Features comparison
            </PricingTableFeatureHead>
            {filteredPlans.map(({ id, ...plan }) => {
              const isFreePlan = id === "free";
              const isSamePlan = workspace.plan === id;
              // Hold the paid plan's button until the interval is known, so it
              // never flashes "Current Plan" on the wrong tab.
              const isIntervalLoading =
                isSamePlan && !isFreePlan && intervalQuery.isPending;
              // A resolved `null` (no subscription, legacy price) matches on the
              // plan alone. A failed fetch leaves both intervals selectable:
              // re-applying the price the customer already pays is a no-op.
              const isCurrentPlan =
                isSamePlan &&
                (isFreePlan ||
                  (intervalQuery.isSuccess &&
                    (currentInterval === null ||
                      currentInterval === interval)));
              const isIntervalSwitch =
                isSamePlan &&
                intervalQuery.isSuccess &&
                currentInterval !== null &&
                currentInterval !== interval;
              const price = getPriceConfig(id, currency, interval);
              const isTrialOffer =
                canTrial && id === "starter" && interval === "monthly";
              return (
                <PricingTablePlanHead key={id} recommended={id === recommended}>
                  <PricingTablePlanSummary>
                    <Text as="p" font="cal" size="lg">
                      {plan.title}
                    </Text>
                    <PricingTablePlanNote>
                      {plan.description}
                    </PricingTablePlanNote>
                    {isTrialOffer ? (
                      <PricingTablePlanNote variant="offer">
                        Free for {TRIAL_DAYS} days. No credit card needed.
                      </PricingTablePlanNote>
                    ) : null}
                  </PricingTablePlanSummary>
                  <Text as="div" align="right">
                    {isFreePlan ? (
                      <Text as="p" font="mono" size="lg">
                        Free
                      </Text>
                    ) : (
                      <Text as="p">
                        <Text font="mono" size="lg">
                          {new Intl.NumberFormat(price.locale, {
                            style: "currency",
                            currency: price.currency,
                          }).format(price.value)}
                        </Text>
                        <Text tone="muted" size="sm">
                          {interval === "yearly" ? "/year" : "/month"}
                        </Text>
                      </Text>
                    )}
                  </Text>
                  <Button
                    size="sm"
                    type="button"
                    variant={id === recommended ? "default" : "outline"}
                    onClick={() => {
                      if (isTrialOffer || isFreePlan || !isPaidWorkspace) {
                        choosePlan(id, isTrialOffer);
                        return;
                      }
                      setConfirm({
                        id,
                        kind: isSamePlan
                          ? "interval"
                          : planOrder.indexOf(id) >
                              planOrder.indexOf(workspace.plan)
                            ? "upgrade"
                            : "downgrade",
                      });
                    }}
                    disabled={isPending || isCurrentPlan || isIntervalLoading}
                  >
                    {isIntervalLoading
                      ? "Loading..."
                      : isCurrentPlan
                        ? isTrialing
                          ? "On trial"
                          : "Current plan"
                        : pendingPlan === id
                          ? "Choosing..."
                          : isIntervalSwitch
                            ? `Switch to ${interval}`
                            : isTrialOffer
                              ? `Start ${TRIAL_DAYS}-day trial`
                              : isTrialing && !isFreePlan
                                ? "Upgrade now"
                                : "Choose"}
                  </Button>
                </PricingTablePlanHead>
              );
            })}
          </PricingTableHeaderRow>
          {pinned ? (
            <PricingTablePinnedRow>
              <FeatureCells
                feature={pinned}
                plans={filteredPlans}
                currency={currency}
                interval={interval}
                gcpEnabled={gcpEnabled}
              />
            </PricingTablePinnedRow>
          ) : null}
        </PricingTableHeader>
        <TableBody>
          {Object.entries(featureGroups).map(
            ([groupKey, { label, features }]) => {
              const rows = features.filter((feature) => feature !== pinned);
              const isOpen =
                openGroups[groupKey] ??
                (!collapsed || groupKey === defaultOpenGroup);
              if (rows.length === 0) return null;
              return (
                <Fragment key={groupKey}>
                  <PricingTableGroupRow colSpan={filteredPlans.length + 1}>
                    <PricingTableGroupTrigger
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpenGroups((prev) => ({
                          ...prev,
                          [groupKey]: !isOpen,
                        }))
                      }
                    >
                      {label}
                      <Text tone="muted" font="mono" size="xs" weight="normal">
                        {rows.length}
                      </Text>
                    </PricingTableGroupTrigger>
                  </PricingTableGroupRow>
                  {isOpen
                    ? rows.map((feature) => (
                        <TableRow key={groupKey + feature.value}>
                          <FeatureCells
                            feature={feature}
                            plans={filteredPlans}
                            recommended={recommended}
                            currency={currency}
                            interval={interval}
                            gcpEnabled={gcpEnabled}
                          />
                        </TableRow>
                      ))
                    : null}
                </Fragment>
              );
            },
          )}
        </TableBody>
      </PricingTable>
      <ConfirmPlanChangeDialog
        change={confirm}
        currentPlan={workspace.plan}
        interval={interval}
        currency={currency || "USD"}
        isTrialing={isTrialing}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        onConfirm={(id) => {
          setConfirm(null);
          choosePlan(id);
        }}
      />
    </PricingTableRoot>
  );
}
