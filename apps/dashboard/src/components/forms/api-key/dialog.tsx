"use client";

import type { SettableScope } from "@openstatus/db/src/schema/api-keys/constants";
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
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { InlineCode } from "@/components/common/inline/code";
import { FormDialogContent } from "@/components/content/form/fields";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { useTRPC } from "@/lib/trpc/client";

import { ApiKeyForm } from "./form";

export function CreateApiKeyDialog({
  children,
  defaultScopes,
  open: controlledOpen,
  onOpenChange,
}: {
  children?: React.ReactNode;
  defaultScopes?: SettableScope[];
} & (
  | { open?: undefined; onOpenChange?: (open: boolean) => void }
  /** Keep it mounted once closed: the new key shows in a second dialog. */
  | { open: boolean; onOpenChange: (open: boolean) => void }
)) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy, isCopied } = useCopyToClipboard();
  const [result, setResult] = useState<{
    token: string;
    key: string;
  } | null>(null);
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });

  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const createApiKeyMutation = useMutation(
    trpc.apiKey.create.mutationOptions(),
  );

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
        <FormDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.body.style.pointerEvents = "";
          }}
        >
          <DialogHeader>
            <DialogTitle>Create API key</DialogTitle>
            <DialogDescription>
              Create a new API key to access your workspace data.
            </DialogDescription>
          </DialogHeader>
          <ApiKeyForm
            defaultValues={{ scopes: defaultScopes }}
            submitDisabled={!workspace}
            onCancel={() => setOpen(false)}
            onSubmit={async (values) => {
              const data = await createApiKeyMutation.mutateAsync({
                name: values.name.trim(),
                description: values.description?.trim() || undefined,
                expiresAt: values.expiresAt
                  ? new Date(values.expiresAt)
                  : undefined,
                scopes: values.scopes,
              });
              if (!data) {
                throw new Error("Failed to create API key");
              }
              queryClient.invalidateQueries({
                queryKey: trpc.apiKey.list.queryKey(),
              });
              setResult({ token: data.token, key: data.key.name });
              setOpen(false);
            }}
          />
        </FormDialogContent>
      </Dialog>
      <AlertDialog open={!!result} onOpenChange={() => setResult(null)}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.body.style.pointerEvents = "";
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>API key created</AlertDialogTitle>
            <AlertDialogDescription>
              Ensure you copy your API key before closing this dialog. You will
              not see it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Stack direction="row">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                copy(result?.token || "", {
                  successMessage: "Copied API key to clipboard",
                });
              }}
            >
              <InlineCode>{result?.token}</InlineCode>
              {isCopied ? (
                <Icon icon={Check} tone="muted" />
              ) : (
                <Icon icon={Copy} tone="muted" />
              )}
            </Button>
          </Stack>
          <AlertDialogFooter>
            <Button onClick={() => setResult(null)}>Done</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
