"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormSheetSubscriber } from "@/components/forms/subscriber/sheet";
import { toComponentOptions } from "@/data/page-components.client";
import { useTRPC } from "@/lib/trpc/client";

/**
 * Add-subscriber sheet with the mutation attached. `children` is the trigger.
 * On a plan without subscribers, `open` shows the upgrade dialog instead.
 */
export function FormSheetSubscriberCreate({
  children,
  pageId,
  open,
  onOpenChange,
}: {
  children?: React.ReactNode;
  pageId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const available = workspace?.limits["status-subscribers"] === true;
  const { data: page } = useQuery(
    trpc.page.get.queryOptions({ id: pageId }, { enabled: available }),
  );
  const { data: components } = useQuery(
    trpc.pageComponent.list.queryOptions({ pageId }, { enabled: available }),
  );
  const createMutation = useMutation(
    trpc.pageSubscriber.createSubscription.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.pageSubscriber.list.queryKey({ pageId }),
        }),
    }),
  );

  if (!workspace) return null;

  if (!available) {
    return (
      <UpgradeDialog
        open={open}
        onOpenChange={onOpenChange}
        limit="status-subscribers"
      />
    );
  }

  return (
    <FormSheetSubscriber
      open={open}
      onOpenChange={onOpenChange}
      items={toComponentOptions(
        components ?? [],
        page?.pageComponentGroups ?? [],
      )}
      onSubmit={async (values) => {
        if (values.channelType === "email") {
          await createMutation.mutateAsync({
            pageId,
            channelType: "email",
            email: values.email,
            name: values.name || null,
            componentIds: values.componentIds,
          });
        } else {
          await createMutation.mutateAsync({
            pageId,
            channelType: "webhook",
            webhookUrl: values.webhookUrl,
            name: values.name || null,
            headers: values.headers,
            componentIds: values.componentIds,
          });
        }
      }}
    >
      {children}
    </FormSheetSubscriber>
  );
}
