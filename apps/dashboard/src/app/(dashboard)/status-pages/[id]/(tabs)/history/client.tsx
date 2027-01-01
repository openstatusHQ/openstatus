"use client";

import { Calendar, Info, Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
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
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useParams } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { InlineButton } from "@/components/common/button/inline-button";
import { InlineControlGroup } from "@/components/common/inline/control";
import { Link } from "@/components/common/link/link";
import { NoteDismissible } from "@/components/common/note/dismissible";
import { Note, NoteButton } from "@/components/common/note/note";
import {
  BillingOverlay,
  BillingOverlayButton,
  BillingOverlayContainer,
  BillingOverlayContent,
  BillingOverlayDescription,
} from "@/components/content/billing/overlay";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
import { ShareImageDialog } from "@/components/share/share-image-dialog";
import { CalculationSelect } from "@/components/status-page-history/calculation-select";
import { HighlightSelect } from "@/components/status-page-history/highlight-select";
import { HistoryOverview } from "@/components/status-page-history/history-overview";
import { PeriodSelect } from "@/components/status-page-history/period-select";
import { UptimeCalculation } from "@/components/status-pages/uptime-calculation";
import { useHighlightThreshold } from "@/data/history-highlight.client";
import { historyMetric, historyRows } from "@/data/status-page-history";
import {
  UPTIME_DOCS_URL,
  UPTIME_MODES,
} from "@/data/uptime-calculation.client";
import { defaultHistoryPeriod } from "@/data/uptime-history.client";
import { shareUrl } from "@/lib/share/options";
import { useTRPC } from "@/lib/trpc/client";

import { buildExampleHistory } from "./examples";
import { searchParamsParsers } from "./search-params";

const formatUptime = (value: number | null | undefined) =>
  typeof value === "number" ? `${value}%` : "…";

export function Client() {
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const [{ calculation, period, month }, setSearchParams] =
    useQueryStates(searchParamsParsers);
  const [openDialog, setOpenDialog] = useState(false);
  const [threshold, setThreshold] = useHighlightThreshold();
  const [openConfirm, setOpenConfirm] = useState(false);
  const queryClient = useQueryClient();

  const { data: page } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const historyLimit = workspace?.limits["uptime-history"] ?? 0;
  const isLimited = workspace?.limits["uptime-history"] === 0;

  const { data: liveHistory, isPlaceholderData } = useQuery({
    ...trpc.page.getUptimeHistory.queryOptions({
      id: Number.parseInt(id),
      mode: calculation ?? undefined,
      months: period ?? undefined,
    }),
    enabled: !!workspace && !isLimited,
    // switching calculation or period keeps the last numbers until the new ones land
    placeholderData: keepPreviousData,
  });

  // same key as the history above until another calculation is previewed
  const { data: publicHistory } = useQuery({
    ...trpc.page.getUptimeHistory.queryOptions({
      id: Number.parseInt(id),
      months: period ?? undefined,
    }),
    enabled: !!workspace && !isLimited,
  });
  const updateConfiguration = useMutation(
    trpc.page.updatePageConfiguration.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({
          queryKey: trpc.page.pathKey(),
        });
        await setSearchParams({ calculation: null });
        setOpenConfirm(false);
      },
    }),
  );

  const exampleHistory = useMemo(
    () => (isLimited ? buildExampleHistory() : null),
    [isLimited],
  );
  const history = isLimited ? exampleHistory : liveHistory;
  const metric = historyMetric(null, history?.mode ?? "requests");
  const rows = useMemo(
    () => historyRows(history?.rows ?? [], metric),
    [history?.rows, metric],
  );

  if (!history) return null;

  const configured =
    UPTIME_MODES.find((m) => m.value === history.configuredMode) ??
    UPTIME_MODES[0];
  const current =
    UPTIME_MODES.find((m) => m.value === history.mode) ?? configured;
  const isPreview = current.value !== configured.value;
  // the tab follows the click; `current` lags until its numbers land
  const selected =
    UPTIME_MODES.find((m) => m.value === calculation) ?? configured;
  // placeholder data is the previous calculation or period, not the selected one
  const isSettled = !isPlaceholderData && current.value === selected.value;
  const configurationHref = `/status-pages/${id}/components#components-configuration`;
  const countsRequests =
    current.value === "requests" || current.value === "runs";
  const showRuns = metric === "runs";
  const uptime = showRuns ? history.summary.runsUptime : history.summary.uptime;
  const publicSummary = publicHistory?.summary;
  const publicUptime =
    configured.value === "runs"
      ? publicSummary?.runsUptime
      : publicSummary?.uptime;
  const delta =
    isSettled && typeof uptime === "number" && typeof publicUptime === "number"
      ? uptime - publicUptime
      : null;
  const partial = showRuns ? history.runsPartial : history.partial;
  const hasAnyData = rows.some((row) =>
    Object.values(row.months).some((value) => value !== null),
  );

  const overview = (
    <HistoryOverview
      rows={rows}
      months={history.months}
      month={month}
      onMonthChange={(next) => setSearchParams({ month: next })}
      timeZone={history.timeZone}
      mode={current.value}
      isPreview={isPreview}
      threshold={isLimited ? null : threshold}
    />
  );

  return (
    <SectionGroup>
      <Section id="history">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>{page?.title}</SectionTitle>
            <SectionDescription>
              {isLimited
                ? "Example data. Upgrade to see your page's long-term uptime."
                : `Uptime per month, built from your page's components. Months and days in ${history.timeZone}.`}
            </SectionDescription>
          </SectionHeader>
          {/* example data is not for sharing */}
          {isLimited || !page ? null : (
            <SectionHeaderActions>
              <ShareImageDialog
                name={page.title}
                images={[
                  {
                    value: "history",
                    label: "History",
                    // a page with many components: the full length grows with them, up to the image's cap
                    full: true,
                    url: shareUrl(`/api/share/status-page/${id}/history`, {
                      months: period,
                      threshold,
                      calculation,
                    }),
                  },
                ]}
              />
            </SectionHeaderActions>
          )}
        </SectionHeaderRow>
        {!isLimited ? (
          <InlineControlGroup>
            <CalculationSelect
              value={current.value}
              configured={configured.value}
              onValueChange={(mode) => setSearchParams({ calculation: mode })}
            />
            <PeriodSelect
              value={Math.min(
                period ?? defaultHistoryPeriod(historyLimit),
                historyLimit,
              )}
              limit={historyLimit}
              onValueChange={(next) => setSearchParams({ period: next })}
            />
            <HighlightSelect value={threshold} onValueChange={setThreshold} />
          </InlineControlGroup>
        ) : null}
        {!isLimited ? (
          <Text as="div" tone="muted" size="sm">
            {isPreview ? (
              <>
                Previewing. Visitors see {configured.label}.{" "}
                <InlineButton
                  onClick={() => setSearchParams({ calculation: null })}
                >
                  Back to public
                </InlineButton>
              </>
            ) : (
              "Counted like your public page."
            )}{" "}
            The highlight is kept in this browser.
          </Text>
        ) : null}
        {!isLimited ? (
          <NoteDismissible
            cookieKey="note_reports_global_status_pages"
            until={new Date("2027-03-01")}
          >
            <Info />
            Need one report across all your status pages? Let us know.
            <FormDialogSupportContact
              defaultValues={{
                type: "feature",
                message:
                  "I'm interested in a report across all my status pages. What I need: ",
              }}
            >
              <NoteButton>Tell us what you need</NoteButton>
            </FormDialogSupportContact>
          </NoteDismissible>
        ) : null}
        {!isLimited && partial ? (
          <Note color="warning" size="sm">
            <Info />
            Recent{" "}
            {showRuns
              ? "runs"
              : countsRequests
                ? "requests"
                : "uptime data"}{" "}
            couldn&apos;t be loaded, so the latest months may be incomplete.
          </Note>
        ) : null}
      </Section>
      <Section id="history-overview">
        {isLimited ? (
          <BillingOverlayContainer>
            <BillingOverlayContent>
              <Stack gap="4">{overview}</Stack>
            </BillingOverlayContent>
            <BillingOverlay>
              <BillingOverlayButton
                data-track="paywall_viewed"
                data-limit="uptime-history"
                onClick={() => setOpenDialog(true)}
              >
                <Lock />
                Upgrade
              </BillingOverlayButton>
              <BillingOverlayDescription>
                Keep an overview of your uptime history for up to 24 months.
              </BillingOverlayDescription>
            </BillingOverlay>
            <UpgradeDialog
              open={openDialog}
              onOpenChange={setOpenDialog}
              limit="uptime-history"
            />
          </BillingOverlayContainer>
        ) : // a page without components gets the overview's own "No components"
        hasAnyData || rows.length === 0 ? (
          overview
        ) : (
          <EmptyStateContainer>
            <EmptyStateMedia>
              <Calendar />
            </EmptyStateMedia>
            <EmptyStateTitle>No history yet</EmptyStateTitle>
            <EmptyStateDescription>
              Each month is frozen early in the following month. Until then, it
              is served live.
            </EmptyStateDescription>
          </EmptyStateContainer>
        )}
      </Section>
      <Section id="uptime-calculation">
        <FormCard id="how-uptime-is-calculated">
          <FormCardHeader>
            <FormCardTitle>How uptime is calculated</FormCardTitle>
            <FormCardDescription>
              This page counts{" "}
              <Text tone="foreground" weight="medium">
                {configured.label}
              </Text>
              . Open another tab to preview what would change, here and in the
              history above. <Link href={UPTIME_DOCS_URL}>Learn more</Link>
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent>
            <UptimeCalculation
              mode={selected.value}
              configured={configured.value}
              onModeChange={(mode) =>
                setSearchParams({
                  calculation: mode === configured.value ? null : mode,
                })
              }
            >
              {selected.value !== configured.value ? (
                <Note size="sm">
                  <Info />
                  <Text>
                    Page uptime, {(publicHistory ?? history).months.length}{" "}
                    months:{" "}
                    <Text font="mono">{formatUptime(publicUptime)}</Text>
                    {" → "}
                    <Text font="mono">
                      {formatUptime(isSettled ? uptime : undefined)}
                      {delta !== null
                        ? ` (${delta >= 0 ? "+" : "−"}${Math.abs(delta).toFixed(3)})`
                        : null}
                    </Text>
                  </Text>
                  <NoteButton onClick={() => setOpenConfirm(true)}>
                    Use {selected.label}
                  </NoteButton>
                </Note>
              ) : null}
            </UptimeCalculation>
          </FormCardContent>
          <FormCardFooter wrap justify="start">
            <FormCardFooterInfo>
              Also in{" "}
              <Link href={configurationHref}>
                Components &gt; Components configuration
              </Link>
              . Months follow{" "}
              <Link href={`/status-pages/${id}/edit#timezone`}>
                Settings &gt; Timezone
              </Link>
              .
            </FormCardFooterInfo>
          </FormCardFooter>
        </FormCard>
        <AlertDialog open={openConfirm} onOpenChange={setOpenConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Use {selected.label}?</AlertDialogTitle>
              <AlertDialogDescription>
                Your public status page switches from {configured.label} to{" "}
                {selected.label}. The uptime visitors see changes right away.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={updateConfiguration.isPending}
                onClick={(event) => {
                  // stay open on error so it can be retried
                  event.preventDefault();
                  const manual = selected.value === "manual";
                  toast.promise(
                    updateConfiguration.mutateAsync({
                      id: Number.parseInt(id),
                      configuration: {
                        ...page?.configuration,
                        type: manual ? "manual" : "absolute",
                        value: selected.value,
                      },
                    }),
                    {
                      loading: "Saving...",
                      success: "Saved",
                      error: (error) =>
                        isTRPCClientError(error)
                          ? error.message
                          : "Failed to save",
                    },
                  );
                }}
              >
                Use {selected.label}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Section>
    </SectionGroup>
  );
}
