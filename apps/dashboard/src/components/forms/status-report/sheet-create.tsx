"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  FormSheetBody,
  FormSheetContent,
  FormSheetDescription,
  FormSheetFooter,
  FormSheetHeader,
  FormSheetTitle,
  FormSheetTrigger,
  FormSheetWithDirtyProtection,
} from "@/components/content/form/sheet";
import {
  FormSheetEmpty,
  FormSheetNotice,
  FormSheetSection,
} from "@/components/content/form/sheet-parts";
import { EmptyStateTitle } from "@/components/content/layout/empty-state";
import { SaveAsDraftButton } from "@/components/drafts/submit-intent";
import { FormStatusReport } from "@/components/forms/status-report/form";
import { toComponentOptions } from "@/data/page-components.client";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { useTRPC } from "@/lib/trpc/client";

/**
 * Create-report sheet with a status page selector — for surfaces that are
 * not scoped to a single page (e.g. /overview). `children` is the trigger.
 */
export function FormSheetStatusReportCreate({
  children,
  open: controlledOpen,
  onOpenChange,
  defaultPageId,
  incidentId,
  onCreated,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pre-scopes the sheet to a page and hides the selector. */
  defaultPageId?: number;
  /** Links the new report to an incident on create. */
  incidentId?: number;
  onCreated?: () => void;
}) {
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: pages } = useQuery(trpc.page.list.queryOptions());
  // The command palette keeps this sheet mounted on every page.
  const { data: statusReports } = useQuery(
    trpc.statusReport.list.queryOptions({}, { enabled: open }),
  );

  const pageId =
    defaultPageId ??
    (pages?.length === 1 ? pages[0].id : (selectedPageId ?? undefined));

  const { data: page } = useQuery(
    trpc.page.get.queryOptions(
      { id: pageId ?? 0 },
      { enabled: pageId !== undefined },
    ),
  );

  const sendStatusReportUpdateMutation = useMutation(
    trpc.subscriberNotification.statusReport.mutationOptions(),
  );
  const createStatusReportMutation = useMutation(
    trpc.statusReport.create.mutationOptions({
      onSuccess: (statusReport) => {
        // a draft is not public: there is nothing to notify about yet
        if (statusReport.state === "draft") {
          queryClient.invalidateQueries({ queryKey: trpc.draft.pathKey() });
          return;
        }
        if (statusReport.notifySubscribers) {
          sendStatusReportUpdateMutation.mutate({
            id: statusReport.initialUpdateId,
          });
        }
        // no-input prefix key — matches every statusReport.list query
        queryClient.invalidateQueries({
          queryKey: trpc.statusReport.list.queryKey(),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.page.list.queryKey(),
        });
        onCreated?.();
      },
    }),
  );

  const unresolvedReport =
    pageId !== undefined
      ? statusReports?.find(
          (r) => r.pageId === pageId && r.status !== "resolved",
        )
      : undefined;

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Status report</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the status of your report.
          </FormSheetDescription>
        </FormSheetHeader>
        {defaultPageId === undefined && pages && pages.length > 1 ? (
          <>
            <FormSheetSection>
              <Label htmlFor="status-page-select">Status page</Label>
              <Select
                value={pageId !== undefined ? String(pageId) : undefined}
                onValueChange={(value) => setSelectedPageId(Number(value))}
              >
                <SelectTrigger id="status-page-select" size="sm">
                  <SelectValue placeholder="Select a status page" />
                </SelectTrigger>
                <SelectContent>
                  {pages.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSheetSection>
            <Separator />
          </>
        ) : null}
        {unresolvedReport ? (
          <>
            <FormSheetNotice>
              An unresolved report already exists for this page. Consider adding
              a <Text weight="semibold">status report update</Text> instead.
            </FormSheetNotice>
            <Separator />
          </>
        ) : null}
        {pageId !== undefined ? (
          <FormSheetBody scroll="always">
            <FormStatusReport
              key={pageId}
              id="status-report-form"
              items={toComponentOptions(
                page?.pageComponents ?? [],
                page?.pageComponentGroups ?? [],
              )}
              onSubmit={async (values, intent) => {
                // NOTE: for type safety, we need to check if the values have a date property
                // because of the union type
                if ("date" in values) {
                  // every selected component gets an impact row — fresh
                  // reports are never legacy; fallback must match the
                  // picker's defaultImpact
                  const componentImpacts = values.pageComponents.map(
                    (pageComponentId) => ({
                      pageComponentId,
                      impact:
                        values.componentImpacts?.find(
                          (ci) => ci.pageComponentId === pageComponentId,
                        )?.impact ?? ("degraded_performance" as const),
                    }),
                  );
                  await createStatusReportMutation.mutateAsync({
                    title: values.title,
                    status: values.status,
                    pageId,
                    pageComponents: values.pageComponents,
                    componentImpacts,
                    date: values.date,
                    message: values.message,
                    notifySubscribers: values.notifySubscribers,
                    incidentId,
                    draft: intent.draft,
                  });
                  setOpen(false);
                }
              }}
            />
          </FormSheetBody>
        ) : (
          <FormSheetEmpty>
            <EmptyStateTitle>
              {pages?.length === 0
                ? "No status pages found"
                : "Select a status page"}
            </EmptyStateTitle>
          </FormSheetEmpty>
        )}
        <FormSheetFooter>
          <SaveAsDraftButton
            form="status-report-form"
            disabled={pageId === undefined}
          />
          <Button
            type="submit"
            form="status-report-form"
            disabled={pageId === undefined}
          >
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
