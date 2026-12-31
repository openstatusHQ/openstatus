"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "@/lib/trpc/client";

/**
 * Publish, save and discard a draft. A publish changes a status report or a
 * maintenance, so every list that shows one is refetched with the drafts.
 */
export function useDraftActions() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refreshDrafts = () =>
    queryClient.invalidateQueries({ queryKey: trpc.draft.pathKey() });
  const refreshAll = () =>
    Promise.all([
      refreshDrafts(),
      queryClient.invalidateQueries({
        queryKey: trpc.statusReport.pathKey(),
      }),
      queryClient.invalidateQueries({ queryKey: trpc.maintenance.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.page.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.incident.pathKey() }),
    ]);

  const publish = useMutation(
    // a refused publish (stale, expired) changes what the draft shows too
    trpc.draft.publish.mutationOptions({ onSettled: refreshAll }),
  );
  const update = useMutation(
    trpc.draft.update.mutationOptions({ onSuccess: refreshDrafts }),
  );
  const discard = useMutation(
    trpc.draft.discard.mutationOptions({ onSuccess: refreshDrafts }),
  );

  return {
    publish,
    update,
    discard,
    isPending: publish.isPending || update.isPending || discard.isPending,
  };
}
