"use client";

import { Info, Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { useParams } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useMemo, useState } from "react";

import { InlineControlGroup } from "@/components/common/inline/control";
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
import { MonitorHistoryOverview } from "@/components/monitor-history/monitor-history-overview";
import { ShareImageDialog } from "@/components/share/share-image-dialog";
import { HighlightSelect } from "@/components/status-page-history/highlight-select";
import { PeriodSelect } from "@/components/status-page-history/period-select";
import { useHighlightThreshold } from "@/data/history-highlight.client";
import {
  type HistorySource,
  historyMonths,
  historySourceLabel,
  sumChecks,
} from "@/data/monitor-history.client";
import {
  exampleReportMonths,
  rarelyOpensOutages,
  reportRange,
} from "@/data/monitor-report.client";
import {
  type CheckCounts,
  checkHistorySince,
  historyPeriodMonths,
  exampleUptimeCounts,
} from "@/data/uptime-history.client";
import { useNow } from "@/hooks/use-now";
import { shareUrl } from "@/lib/share/options";
import { useTRPC } from "@/lib/trpc/client";

import { searchParamsParsers } from "./search-params";

export function Client() {
  const { id } = useParams<{ id: string }>();
  const monitorId = Number.parseInt(id);
  const trpc = useTRPC();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [threshold, setThreshold] = useHighlightThreshold();
  const [{ source: requestedSource, period, month }, setSearchParams] =
    useQueryStates(searchParamsParsers);

  // recomputed when the UTC month rolls over under an open tab
  const now = useNow(60_000);
  const utcMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const historyLimit = workspace?.limits["uptime-history"] ?? 0;
  const isLimited = !!workspace && historyLimit === 0;
  const periodMonths = historyPeriodMonths(period, historyLimit);
  const range = useMemo(
    () => reportRange(new Date(), periodMonths),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- utcMonth is the trigger: the range moves when the UTC month rolls over
    [utcMonth, periodMonths],
  );

  const { data: monitor } = useQuery(
    trpc.monitor.get.queryOptions({ id: monitorId }),
  );
  const { data: report } = useQuery({
    ...trpc.monitorIncident.report.queryOptions({ monitorId, ...range }),
    placeholderData: (previous) => previous,
  });
  const { data: history } = useQuery({
    ...trpc.monitor.getUptimeHistory.queryOptions({ id: monitorId }),
    enabled: !!workspace && !isLimited,
  });

  const examples = useMemo(
    () =>
      isLimited
        ? { months: exampleReportMonths(), requests: exampleUptimeCounts() }
        : null,
    [isLimited],
  );

  if (!workspace || !monitor || !report) return null;

  const reportMonths = examples?.months ?? report.months;
  const from = reportMonths[0]?.month.slice(0, 10) ?? "";
  const inWindow = (counts: CheckCounts[]) =>
    counts.filter((c) => c.day >= from);
  const requests = inWindow(examples?.requests ?? history?.days ?? []);
  const runs = inWindow(history?.runs ?? []);
  // a failed runs read keeps the tab so its warning still shows
  const showRuns =
    !isLimited &&
    !!history?.runs &&
    (history.runs.length > 0 || history.runsPartial);
  const source =
    requestedSource === "runs" && !showRuns ? "requests" : requestedSource;
  const incidents = examples ? [] : report.incidents;
  const target = examples ? null : threshold;
  const months = historyMonths(reportMonths, incidents, requests, runs);
  const since = checkHistorySince(history?.days ?? []);
  const partial = source === "runs" ? history?.runsPartial : history?.partial;

  const shareImage = (value: HistorySource) => ({
    value,
    label: historySourceLabel[value],
    // a landscape holds half a year: the full length shows every month
    full: true,
    url: shareUrl(`/api/share/monitor/${id}/history`, {
      source: value,
      months: periodMonths,
      threshold,
    }),
  });

  const overview = (
    <MonitorHistoryOverview
      title={monitor.name}
      months={months}
      incidents={incidents}
      requests={requests}
      runs={runs}
      showRuns={showRuns}
      source={source}
      onSourceChange={(next) =>
        setSearchParams({ source: next === "outages" ? null : next })
      }
      month={month}
      onMonthChange={(next) => setSearchParams({ month: next })}
      now={now}
      target={target}
      totals={{
        availability: examples ? null : report.availability,
        requests: sumChecks(requests),
        runs: sumChecks(runs),
      }}
      showChecks={!isLimited}
    />
  );

  return (
    <SectionGroup>
      <Section id="history">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>{monitor.name}</SectionTitle>
            <SectionDescription>
              {isLimited
                ? "Example data. Upgrade to keep your monitor's history."
                : source === "outages"
                  ? "Downtime per month from outages. Excused outages count as up."
                  : `Share of ${source} that passed, independent of outages.`}
            </SectionDescription>
          </SectionHeader>
          {/* example data is not for sharing */}
          {isLimited ? null : (
            <SectionHeaderActions>
              <ShareImageDialog
                name={monitor.name}
                choice="Measured by"
                defaultValue={source}
                images={[
                  shareImage("outages"),
                  shareImage("requests"),
                  // only with runs to draw: a failed read keeps the tab, not an image
                  ...(showRuns && runs.length > 0 ? [shareImage("runs")] : []),
                ]}
              />
            </SectionHeaderActions>
          )}
        </SectionHeaderRow>
        {!isLimited ? (
          <InlineControlGroup>
            <PeriodSelect
              value={periodMonths}
              limit={historyLimit}
              // a month outside the new period would linger in the URL
              onValueChange={(next) =>
                setSearchParams({ period: next, month: null })
              }
            />
            <HighlightSelect value={threshold} onValueChange={setThreshold} />
          </InlineControlGroup>
        ) : null}
        {!isLimited ? (
          <Text as="div" tone="muted" size="sm">
            {source === "outages"
              ? "Availability from outages."
              : `Check success from ${source}.`}{" "}
            Months and days in UTC. The highlight is kept in this browser.
          </Text>
        ) : null}
        {!isLimited ? (
          <NoteDismissible
            cookieKey="note_reports_global_monitors"
            until={new Date("2027-03-01")}
          >
            <Info />
            Need one report across all your monitors? Let us know.
            <FormDialogSupportContact
              defaultValues={{
                type: "feature",
                message:
                  "I'm interested in a report across all my monitors. What I need: ",
              }}
            >
              <NoteButton variant="outline">Tell us what you need</NoteButton>
            </FormDialogSupportContact>
          </NoteDismissible>
        ) : null}
        {source === "outages" && rarelyOpensOutages(monitor) ? (
          <Note size="sm">
            <Info />
            {monitor.jobType === "heartbeat"
              ? report.availability === null
                ? "Nothing was measured in this period. A heartbeat's availability starts with its first ping."
                : "Heartbeat monitors open an outage only when a ping is missed or fails, so availability often reads 100%."
              : "Monitors checked only from private locations rarely open outages, so availability often reads 100%."}
          </Note>
        ) : null}
        {source !== "outages" && !isLimited && since && since > from ? (
          <Note size="sm">
            <Info />
            Check history starts {format(parseISO(since), "MMM d, yyyy")}.
            Availability before that comes from outage records.
          </Note>
        ) : null}
        {source !== "outages" && !isLimited && partial ? (
          <Note color="warning" size="sm">
            <Info />
            Recent {source} couldn&apos;t be loaded, so the last few weeks may
            be incomplete.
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
                onClick={() => setUpgradeOpen(true)}
              >
                <Lock />
                Upgrade
              </BillingOverlayButton>
              <BillingOverlayDescription>
                Keep every day of your monitor&apos;s uptime, year after year.
              </BillingOverlayDescription>
            </BillingOverlay>
          </BillingOverlayContainer>
        ) : (
          overview
        )}
      </Section>
      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        limit="uptime-history"
      />
    </SectionGroup>
  );
}
