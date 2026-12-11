"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { EventRowButton } from "@/components/content/detail/event-list";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

import { useInvalidateIncident } from "./use-invalidate-incident";

export function IncidentAcknowledgeButton({
  incidentId,
  disabled,
  row = false,
  ...props
}: Omit<
  React.ComponentProps<typeof Button>,
  "onClick" | "children" | "className"
> & {
  incidentId: number;
  /** As a quick action in an event row. */
  row?: boolean;
}) {
  const trpc = useTRPC();
  const invalidate = useInvalidateIncident(incidentId);
  const acknowledge = useMutation(
    trpc.incident.acknowledge.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.success("Incident acknowledged");
      },
      onError: (error) =>
        toast.error(errorMessage(error, "Failed to acknowledge")),
    }),
  );
  const Comp = row ? EventRowButton : Button;
  return (
    <Comp
      size="sm"
      {...props}
      disabled={disabled || acknowledge.isPending}
      onClick={() => acknowledge.mutate({ id: incidentId })}
    >
      Acknowledge
    </Comp>
  );
}
