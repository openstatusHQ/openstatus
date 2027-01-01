"use client";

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
import { toast } from "sonner";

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
  FormSheetSection,
} from "@/components/content/form/sheet-parts";
import { EmptyStateTitle } from "@/components/content/layout/empty-state";
import { SaveAsDraftButton } from "@/components/drafts/submit-intent";
import { FormMaintenance } from "@/components/forms/maintenance/form";
import { toComponentOptions } from "@/data/page-components.client";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

/**
 * Create-maintenance sheet with a status page selector — for surfaces that
 * are not scoped to a single page (e.g. /overview). `children` is the trigger.
 */
export function FormSheetMaintenanceCreate({
  children,
  open: controlledOpen,
  onOpenChange,
  defaultPageId,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pre-scopes the sheet to a page and hides the selector. */
  defaultPageId?: number;
}) {
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: pages } = useQuery(trpc.page.list.queryOptions());

  const pageId =
    defaultPageId ??
    (pages?.length === 1 ? pages[0].id : (selectedPageId ?? undefined));

  const { data: page } = useQuery(
    trpc.page.get.queryOptions(
      { id: pageId ?? 0 },
      { enabled: pageId !== undefined },
    ),
  );

  const sendMaintenanceUpdateMutation = useMutation(
    trpc.subscriberNotification.maintenance.mutationOptions({
      onError: (error) => {
        toast.error(errorMessage(error, "Failed to notify subscribers"));
      },
    }),
  );
  const createMaintenanceMutation = useMutation(
    trpc.maintenance.new.mutationOptions({
      onSuccess: (maintenance) => {
        // a draft is not public: there is nothing to notify about yet
        if (maintenance.state === "draft") {
          queryClient.invalidateQueries({ queryKey: trpc.draft.pathKey() });
          return;
        }
        if (maintenance.notifySubscribers) {
          sendMaintenanceUpdateMutation.mutate({
            id: maintenance.initialUpdateId,
          });
        }
        // no-input prefix key — matches every maintenance.list query
        queryClient.invalidateQueries({
          queryKey: trpc.maintenance.list.queryKey(),
        });
      },
    }),
  );

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Maintenance</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the maintenance.
          </FormSheetDescription>
        </FormSheetHeader>
        {defaultPageId === undefined && pages && pages.length > 1 ? (
          <>
            <FormSheetSection>
              <Label htmlFor="maintenance-page-select">Status page</Label>
              <Select
                value={pageId !== undefined ? String(pageId) : undefined}
                onValueChange={(value) => setSelectedPageId(Number(value))}
              >
                <SelectTrigger id="maintenance-page-select" size="sm">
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
        {pageId !== undefined ? (
          <FormSheetBody>
            <FormMaintenance
              key={pageId}
              id="maintenance-form"
              items={toComponentOptions(
                page?.pageComponents ?? [],
                page?.pageComponentGroups ?? [],
              )}
              onSubmit={async (values, intent) => {
                await createMaintenanceMutation.mutateAsync({
                  pageId,
                  title: values.title,
                  message: values.message ?? "",
                  startDate: values.startDate,
                  endDate: values.endDate,
                  pageComponents: values.pageComponents,
                  notifySubscribers: values.notifySubscribers,
                  draft: intent.draft,
                });
                setOpen(false);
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
            form="maintenance-form"
            disabled={pageId === undefined}
          />
          <Button
            type="submit"
            form="maintenance-form"
            disabled={pageId === undefined}
          >
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
