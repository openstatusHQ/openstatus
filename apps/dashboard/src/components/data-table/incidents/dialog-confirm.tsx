"use client";

import type { RouterOutputs } from "@openstatus/api";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/lib/trpc/client";

type Incident = RouterOutputs["monitorIncident"]["list"][number];

export type IncidentConfirmType = "acknowledge" | "resolve" | "unexcuse";

/** Controlled acknowledge/resolve/unexcuse confirmation — stays open on error so the action can be retried. */
export function DialogConfirmIncident({
  incident,
  type,
  open,
  onOpenChange,
}: {
  incident: Incident;
  type: IncidentConfirmType | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // path key: every monitorIncident query (lists and the monitor report)
  const invalidateList = () =>
    queryClient.invalidateQueries({
      queryKey: trpc.monitorIncident.pathKey(),
    });
  const acknowledgeIncidentMutation = useMutation(
    trpc.monitorIncident.acknowledge.mutationOptions({
      onSuccess: invalidateList,
    }),
  );
  const resolveIncidentMutation = useMutation(
    trpc.monitorIncident.resolve.mutationOptions({ onSuccess: invalidateList }),
  );
  const unexcuseIncidentMutation = useMutation(
    trpc.monitorIncident.unexcuse.mutationOptions({
      onSuccess: invalidateList,
    }),
  );

  const handleConfirm = () => {
    startTransition(async () => {
      const mutation = {
        acknowledge: acknowledgeIncidentMutation,
        resolve: resolveIncidentMutation,
        unexcuse: unexcuseIncidentMutation,
      }[type ?? "resolve"];
      const promise = mutation.mutateAsync({ id: incident.id });
      toast.promise(promise, {
        loading: "Confirming...",
        success: "Confirmed",
        error: (error) => {
          if (isTRPCClientError(error)) {
            return error.message;
          }
          return "Failed to confirm";
        },
      });
      try {
        await promise;
        onOpenChange(false);
      } catch (error) {
        console.error("Failed to confirm:", error);
      }
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          // NOTE: bug where the body is not clickable after closing the alert dialog
          event.preventDefault();
          document.body.style.pointerEvents = "";
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Confirm your action</AlertDialogTitle>
          <AlertDialogDescription>
            You are about to <Text weight="semibold">{type}</Text> this outage.
            {type === "unexcuse"
              ? " It counts as downtime again and shows on your status pages."
              : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              handleConfirm();
            }}
            disabled={isPending}
          >
            {isPending ? "Confirming..." : "Confirm"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
