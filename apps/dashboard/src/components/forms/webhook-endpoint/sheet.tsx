"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Check, Copy } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { InlineCode } from "@/components/common/inline/code";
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
import { isSubscribableEventType } from "@/data/webhooks.client";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { useTRPC } from "@/lib/trpc/client";

import { WebhookEndpointForm } from "./form";

type Endpoint = RouterOutputs["webhookEndpoint"]["get"];

export function CreateWebhookEndpointSheet({
  children,
  open: controlledOpen,
  onOpenChange,
}: {
  children?: React.ReactNode;
  /** Keep it mounted once closed: the secret shows in a second dialog. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy, isCopied } = useCopyToClipboard();
  const [created, setCreated] = useState<{ id: number; secret: string } | null>(
    null,
  );
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });
  const { data: endpoints, isPending } = useQuery(
    trpc.webhookEndpoint.list.queryOptions(undefined, { enabled: open }),
  );
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const max = workspace?.limits["webhook-endpoints"];
  const limitReached = max !== undefined && (endpoints?.length ?? 0) >= max;

  const createMutation = useMutation(
    trpc.webhookEndpoint.create.mutationOptions(),
  );

  return (
    <>
      <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
        {children ? (
          <FormSheetTrigger asChild>{children}</FormSheetTrigger>
        ) : null}
        <FormSheetContent width="lg">
          <FormSheetHeader>
            <FormSheetTitle>Create webhook endpoint</FormSheetTitle>
            <FormSheetDescription>
              {limitReached
                ? `You have reached the limit of ${max} endpoints.`
                : "openstatus sends a signed POST request to this URL for every event you select."}
            </FormSheetDescription>
          </FormSheetHeader>
          <FormSheetBody>
            <WebhookEndpointForm
              id="webhook-endpoint-create-form"
              onSubmit={async (values) => {
                const data = await createMutation.mutateAsync({
                  url: values.url.trim(),
                  description: values.description?.trim() || null,
                  eventTypes: values.eventTypes,
                });
                if (!data) {
                  throw new Error("Failed to create webhook endpoint");
                }
                await queryClient.invalidateQueries({
                  queryKey: trpc.webhookEndpoint.list.queryKey(),
                });
                setCreated({ id: data.id, secret: data.secret });
                setOpen(false);
              }}
            />
          </FormSheetBody>
          <FormSheetFooter>
            <Button
              type="submit"
              form="webhook-endpoint-create-form"
              disabled={isPending || limitReached}
            >
              Create endpoint
            </Button>
          </FormSheetFooter>
        </FormSheetContent>
      </FormSheetWithDirtyProtection>
      <AlertDialog open={!!created} onOpenChange={() => setCreated(null)}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.body.style.pointerEvents = "";
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Endpoint created</AlertDialogTitle>
            <AlertDialogDescription>
              Use this signing secret to verify that requests come from
              openstatus. You can reveal it again on the endpoint&apos;s page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Stack direction="row">
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const copied = await copy(created?.secret || "", {
                  withToast: "Copied signing secret to clipboard",
                });
                if (!copied) toast.error("Failed to copy signing secret");
              }}
            >
              <InlineCode>{created?.secret}</InlineCode>
              {isCopied ? (
                <Icon icon={Check} tone="muted" />
              ) : (
                <Icon icon={Copy} tone="muted" />
              )}
            </Button>
          </Stack>
          <AlertDialogFooter>
            <Button variant="outline" asChild>
              <NextLink
                href={`/developers/webhooks/${created?.id}`}
                // the command menu keeps this mounted across pages
                onClick={() => setCreated(null)}
              >
                Open endpoint
              </NextLink>
            </Button>
            <Button onClick={() => setCreated(null)}>Done</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function EditWebhookEndpointSheet({
  endpoint,
  open,
  onOpenChange: setOpen,
}: {
  endpoint: Endpoint;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const formId = `webhook-endpoint-edit-form-${endpoint.id}`;

  const updateMutation = useMutation(
    trpc.webhookEndpoint.update.mutationOptions(),
  );

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Edit webhook endpoint</FormSheetTitle>
          <FormSheetDescription>
            Changes apply to events recorded from now on.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <WebhookEndpointForm
            id={formId}
            defaultValues={{
              url: endpoint.url,
              description: endpoint.description ?? "",
              eventTypes: endpoint.eventTypes.filter(isSubscribableEventType),
            }}
            onSubmit={async (values) => {
              await updateMutation.mutateAsync({
                id: endpoint.id,
                url: values.url.trim(),
                description: values.description?.trim() || null,
                eventTypes: values.eventTypes,
              });
              await Promise.all([
                queryClient.invalidateQueries({
                  queryKey: trpc.webhookEndpoint.get.queryKey({
                    id: endpoint.id,
                  }),
                }),
                queryClient.invalidateQueries({
                  queryKey: trpc.webhookEndpoint.list.queryKey(),
                }),
              ]);
              setOpen(false);
            }}
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form={formId}>
            Save
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
