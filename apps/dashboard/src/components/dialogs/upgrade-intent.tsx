"use client";

import { TRIAL_DAYS } from "@openstatus/api/src/router/stripe/trial-config";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@openstatus/ui/components/ui/dialog";
import type { DialogProps } from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";

import { DialogContentCompact } from "@/components/common/overlay/dialog-content";
import { DialogTextarea } from "@/components/content/dialog-shell";
import { useTRPC } from "@/lib/trpc/client";

/** Asked after an upgrade or trial start; stored as `upgrade-intent` feedback. */
export function UpgradeIntentDialog({
  trial,
  ...props
}: DialogProps & { trial?: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const [message, setMessage] = useState("");
  const feedbackMutation = useMutation(
    trpc.feedback.submit.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.feedback.hasSubmitted.queryKey({
            source: "upgrade-intent",
          }),
        });
        toast.success("Thanks for sharing");
        props.onOpenChange?.(false);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  return (
    <Dialog {...props}>
      <DialogContentCompact>
        <DialogHeader>
          <DialogTitle>What are you using openstatus for?</DialogTitle>
          <DialogDescription>
            {trial
              ? `Your ${TRIAL_DAYS}-day Starter trial has started.`
              : "Your plan is active."}{" "}
            A sentence or two helps us tailor openstatus to you.
          </DialogDescription>
        </DialogHeader>
        <Grid gap="2">
          <Text as="label" srOnly htmlFor={id}>
            What are you using openstatus for?
          </Text>
          <DialogTextarea
            id={id}
            value={message}
            placeholder="Incident response with Slack alerts for on-call, a public status page for customers, uptime checks for our API from multiple regions, uptime reports for compliance, ..."
            onChange={(e) => setMessage(e.target.value)}
            disabled={feedbackMutation.isPending}
          />
        </Grid>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => props.onOpenChange?.(false)}
            disabled={feedbackMutation.isPending}
          >
            Skip
          </Button>
          <Button
            onClick={() =>
              feedbackMutation.mutate({
                source: "upgrade-intent",
                message,
                path: window.location.pathname,
              })
            }
            disabled={feedbackMutation.isPending || !message.trim()}
          >
            {feedbackMutation.isPending ? "Sending..." : "Send"}
          </Button>
        </DialogFooter>
      </DialogContentCompact>
    </Dialog>
  );
}
