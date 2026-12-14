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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";

import { previousSecretExpiry } from "@/data/webhooks.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Endpoint = RouterOutputs["webhookEndpoint"]["get"];

const MASK = "•".repeat(24);

export function SigningSecret({ endpoint }: { endpoint: Endpoint }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy, isCopied } = useCopyToClipboard();
  const [revealed, setRevealed] = useState(false);
  const secretQuery = trpc.webhookEndpoint.getSecret.queryOptions({
    id: endpoint.id,
  });
  const { data: secrets } = useQuery({
    ...secretQuery,
    enabled: revealed,
  });
  const rotateMutation = useMutation(
    trpc.webhookEndpoint.rotateSecret.mutationOptions({
      onSuccess: (rotated) => {
        queryClient.setQueryData(secretQuery.queryKey, rotated);
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.get.queryKey({ id: endpoint.id }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.list.queryKey(),
        });
      },
    }),
  );

  const previousUntil = previousSecretExpiry(endpoint);
  const shown = revealed ? secrets?.secret : undefined;

  return (
    <Stack gap="2">
      <Text as="p" font="mono" size="sm" wrap="break">
        {shown ?? `${SECRET_PREFIX}${MASK}`}
      </Text>
      {previousUntil ? (
        <Text as="p" tone="muted" size="xs">
          The previous secret also signs requests until{" "}
          {format(previousUntil, "LLL dd, HH:mm")}.
        </Text>
      ) : null}
      <Stack direction="row" align="center" gap="2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? <Hide /> : <Show />}
          {revealed ? "Hide" : "Reveal"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            try {
              const { secret } = await queryClient.fetchQuery(secretQuery);
              const copied = await copy(secret, {
                withToast: "Copied signing secret to clipboard",
              });
              if (!copied) toast.error("Failed to copy signing secret");
            } catch (error) {
              toast.error(errorMessage(error));
            }
          }}
        >
          {isCopied ? <Check /> : <Copy />}
          Copy
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm">
              Rotate
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Rotate the signing secret?</AlertDialogTitle>
              <AlertDialogDescription>
                A new secret is generated. For the next 24 hours every request
                is signed with both the new and the current secret, so you can
                deploy the new one without dropping events. After that, only the
                new secret signs.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={rotateMutation.isPending}
                onClick={() => {
                  const promise = rotateMutation.mutateAsync({
                    id: endpoint.id,
                  });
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
    </Stack>
  );
}
