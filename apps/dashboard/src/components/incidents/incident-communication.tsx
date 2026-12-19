"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Add, Linked, Report as ReportIcon, Unlinked } from "@openstatus/icons";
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
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { SearchField } from "@/components/common/inline/search-field";
import { StatusDot } from "@/components/common/status/dot";
import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyMenuNote } from "@/components/content/detail/property-list";
import { FormSheetStatusReportUpdateCreate } from "@/components/forms/status-report-update/sheet-create";
import { FormSheetStatusReportCreate } from "@/components/forms/status-report/sheet-create";
import { statusVariants } from "@/data/status-report-updates.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Incident = NonNullable<RouterOutputs["incident"]["get"]>;

function slackChannelUrl(teamId: string, channelId: string): string {
  return `https://slack.com/app_redirect?team=${teamId}&channel=${channelId}`;
}

/** Mounted twice at once: mutations and dialogs live here; render `dialogs` once. */
export function useIncidentCommunication({ incident }: { incident: Incident }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const report = incident.statusReport;
  const closed = incident.closedAt !== null;
  const [composing, setComposing] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [linking, setLinking] = useState(false);

  const unlink = useMutation(
    trpc.incident.unlinkStatusReport.mutationOptions({
      onSuccess: () => {
        setConfirmUnlink(false);
        return Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.incident.get.queryKey({ id: incident.id }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.incident.linkedStatusReportIds.queryKey(),
          }),
        ]);
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  // The sheet needs components and past updates, which the incident
  // embeds only in part: fetched once the operator asks for it.
  const { data: fullReport } = useQuery({
    ...trpc.statusReport.get.queryOptions({ id: report?.id ?? 0 }),
    enabled: composing && report !== null,
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.incident.get.queryKey({ id: incident.id }),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.incident.listEvents.queryKey({ id: incident.id }),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.incident.linkedStatusReportIds.queryKey(),
      }),
    ]);
  const link = useMutation(
    trpc.incident.linkStatusReport.mutationOptions({ onSuccess: refresh }),
  );
  const linkable = report === null && !closed;
  const { data: reports } = useQuery({
    ...trpc.statusReport.list.queryOptions({ order: "desc" }),
    enabled: linkable,
  });
  const { data: linkedIds } = useQuery({
    ...trpc.incident.linkedStatusReportIds.queryOptions(),
    enabled: linkable,
  });
  // Until both load, the list could offer reports another incident holds.
  const linked = linkedIds ? new Set(linkedIds) : null;
  const linkableReports =
    reports && linked ? reports.filter((r) => !linked.has(r.id)) : [];

  function linkReport(statusReportId: number) {
    setLinking(false);
    toast.promise(link.mutateAsync({ id: incident.id, statusReportId }), {
      loading: "Linking...",
      success: "Status report linked",
      error: (error) => errorMessage(error),
    });
  }

  let reportItem: React.ReactNode;
  if (report) {
    reportItem = (
      <PropertyItem
        label="Status report"
        icon={<StatusDot variant={statusVariants[report.status]} />}
        menu={
          <>
            <DropdownMenuItem onSelect={() => setComposing(true)}>
              <Add />
              Post public update
            </DropdownMenuItem>
            {report.pageId ? (
              <DropdownMenuItem asChild>
                <NextLink
                  href={`/status-pages/${report.pageId}/status-reports/${report.id}`}
                >
                  <ReportIcon />
                  Open report
                </NextLink>
              </DropdownMenuItem>
            ) : null}
            {closed ? null : (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setConfirmUnlink(true)}
                >
                  <Unlinked />
                  Unlink
                </DropdownMenuItem>
              </>
            )}
          </>
        }
      >
        {report.title}
      </PropertyItem>
    );
  } else if (closed) {
    reportItem = (
      <PropertyItem label="Status report" muted>
        Not published
      </PropertyItem>
    );
  } else {
    reportItem = (
      <PropertyItem
        label="Status report"
        // publishing starts from the panel; the line carries a report once
        // there is one to open
        inline="hide"
        muted
        menu={
          <>
            <PropertyMenuNote>
              Nothing here is public. Customers only see what you publish on
              your status page.
            </PropertyMenuNote>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
              <Add />
              Create status report
            </DropdownMenuItem>
            {linkableReports.length > 0 ? (
              <DropdownMenuItem onSelect={() => setLinking(true)}>
                <Linked />
                Link existing
              </DropdownMenuItem>
            ) : null}
          </>
        }
      >
        Not published
      </PropertyItem>
    );
  }

  const defs = (
    <PropertySection label="Communication">
      {reportItem}
      {incident.slackTeamId && incident.slackChannelId ? (
        <PropertyItem
          label="Slack"
          inline="hide"
          href={slackChannelUrl(incident.slackTeamId, incident.slackChannelId)}
          external
        >
          Open channel
        </PropertyItem>
      ) : (
        <PropertyItem label="Slack" inline="hide" muted>
          No channel
        </PropertyItem>
      )}
    </PropertySection>
  );

  const dialogs = (
    <>
      {composing && fullReport ? (
        <FormSheetStatusReportUpdateCreate
          report={fullReport}
          open
          onOpenChange={setComposing}
        />
      ) : null}
      {report ? (
        <AlertDialog open={confirmUnlink} onOpenChange={setConfirmUnlink}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Unlink this status report?</AlertDialogTitle>
              <AlertDialogDescription>
                {report.title} stays on your status page as it is, but updates
                from this incident no longer reach it. You can link it again
                later.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep linked</AlertDialogCancel>
              <AlertDialogAction
                disabled={unlink.isPending}
                onClick={(e) => {
                  e.preventDefault();
                  unlink.mutate({ id: incident.id });
                }}
              >
                Unlink
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      {linkable ? (
        <CommandDialog
          open={linking}
          onOpenChange={setLinking}
          title="Link a status report"
          description="Search the status reports no other incident holds."
        >
          <SearchField variant="dialog" placeholder="Search status reports…" />
          <CommandList>
            <CommandEmpty>No status report found.</CommandEmpty>
            <CommandGroup>
              {linkableReports.map((r) => (
                <CommandItem
                  key={r.id}
                  value={String(r.id)}
                  keywords={[r.title, r.page.title, r.status]}
                  onSelect={() => linkReport(r.id)}
                >
                  <StatusDot variant={statusVariants[r.status]} />
                  <Text truncate>{r.title}</Text>
                  <Text tone="muted" size="xs" truncate push>
                    {r.page.title}
                  </Text>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </CommandDialog>
      ) : null}
      {/* Mounted on demand: the sheet fetches pages as soon as it renders. */}
      {createOpen ? (
        <FormSheetStatusReportCreate
          open
          onOpenChange={setCreateOpen}
          incidentId={incident.id}
          onCreated={() => refresh().catch(console.error)}
        />
      ) : null}
    </>
  );

  return { defs, dialogs };
}
