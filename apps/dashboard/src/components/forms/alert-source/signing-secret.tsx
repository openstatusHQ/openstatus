"use client";

import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { SigningSecretProperty } from "@/components/forms/webhook-endpoint/signing-secret";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

const SUMMARY = "•".repeat(10);

/** Held above the properties, which are mounted twice. */
export function useAlertSourceSigningSecret(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy: copyToClipboard } = useCopyToClipboard();
  const [revealed, setRevealed] = useState(false);
  const secretQuery = trpc.alertSource.getSigningSecret.queryOptions({ id });
  const { data } = useQuery({ ...secretQuery, enabled: revealed });

  async function copy() {
    try {
      const fetched = await queryClient.fetchQuery(secretQuery);
      if (!fetched?.secret) return;
      const copied = await copyToClipboard(fetched.secret, {
        withToast: "Copied signing secret to clipboard",
      });
      if (!copied) toast.error("Failed to copy signing secret");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return {
    // Copy fills the cache too: only a reveal puts the secret on the page
    shown: revealed ? (data?.secret ?? undefined) : undefined,
    revealed,
    toggleRevealed: () => setRevealed((value) => !value),
    copy,
  };
}

export function AlertSourceSigningSecret({
  state,
}: {
  state: ReturnType<typeof useAlertSourceSigningSecret>;
}) {
  return <SigningSecretProperty state={state} summary={SUMMARY} />;
}
