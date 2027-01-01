"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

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
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { templateDefinition } from "@/lib/escalation-path/draft";
import { useTRPC } from "@/lib/trpc/client";

import { FormEscalationPath } from "./form";

/** Creates a disabled path from a template and opens its editor. */
export function CreateEscalationPathSheet({
  children,
  open: controlledOpen,
  onOpenChange,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });
  const create = useMutation(trpc.escalationPath.create.mutationOptions());
  const { data: channels = [] } = useQuery({
    ...trpc.notification.list.queryOptions(),
    enabled: open,
  });

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent>
        <FormSheetHeader>
          <FormSheetTitle>Create escalation path</FormSheetTitle>
          <FormSheetDescription>
            A path decides who is notified about an alert, and who is next when
            nobody acknowledges.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormEscalationPath
            id="escalation-path-create-form"
            channels={channels}
            onSubmit={async (values) => {
              const path = await create.mutateAsync({
                name: values.name,
                // off until its steps are set up
                enabled: false,
                definition: templateDefinition(
                  values.template,
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                  // the form requires a channel for every slot it shows
                  [
                    Number(values.channels[0]),
                    ...values.channels.slice(1).filter(Boolean).map(Number),
                  ],
                ),
              });
              await queryClient.invalidateQueries({
                queryKey: trpc.escalationPath.list.queryKey(),
              });
              setOpen(false);
              if (path) router.push(`/on-call/escalation-paths/${path.id}`);
            }}
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="escalation-path-create-form">
            Create
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
