"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Check, Copy, Hide, Show } from "@openstatus/icons";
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
  AlertDialogTrigger,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { SECRET_PREFIX } from "@openstatus/webhook";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";

import { InlineCode } from "@/components/common/inline/code";
import { previousSecretExpiry } from "@/data/webhooks.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Endpoint = RouterOutputs["webhook"]["get"];

const MASK = "•".repeat(24);

export function SigningSecret({ endpoint }: { endpoint: Endpoint }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy, isCopied } = useCopyToClipboard();
  const [revealed, setRevealed] = useState(false);
  const rotateMutation = useMutation(
    trpc.webhook.rotateSecret.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.webhook.get.queryKey({ id: endpoint.id }),
        }),
    }),
  );

  const previousUntil = previousSecretExpiry(endpoint);

  return (
    <Stack gap="2">
      <Stack direction="row" align="center" gap="1">
        <InlineCode variant="chip">
          {revealed ? endpoint.secret : `${SECRET_PREFIX}${MASK}`}
        </InlineCode>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={
            revealed ? "Hide signing secret" : "Reveal signing secret"
          }
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? <Hide /> : <Show />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Copy signing secret"
          onClick={() =>
            copy(endpoint.secret, {
              successMessage: "Copied signing secret to clipboard",
            })
          }
        >
          {isCopied ? <Check /> : <Copy />}
        </Button>
      </Stack>
      {previousUntil ? (
        <Text as="p" tone="muted" size="xs">
          The previous secret also signs requests until{" "}
          {format(previousUntil, "LLL dd, HH:mm")}.
        </Text>
      ) : null}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Stack direction="row">
            <Button variant="outline" size="sm">
              Rotate secret
            </Button>
          </Stack>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate the signing secret?</AlertDialogTitle>
            <AlertDialogDescription>
              A new secret is generated. For the next 24 hours every request is
              signed with both the new and the current secret, so you can deploy
              the new one without dropping events. After that, only the new
              secret signs.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={rotateMutation.isPending}
              onClick={() => {
                const promise = rotateMutation.mutateAsync({ id: endpoint.id });
                toast.promise(promise, {
                  loading: "Rotating...",
                  success: "Secret rotated",
                  error: (error) => errorMessage(error),
                });
                promise.then(() => setRevealed(true)).catch(() => undefined);
              }}
            >
              Rotate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Stack>
  );
}
