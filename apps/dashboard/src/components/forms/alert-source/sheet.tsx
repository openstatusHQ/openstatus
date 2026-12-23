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
import { useTRPC } from "@/lib/trpc/client";

import { FormAlertSource } from "./form";

/** Creates a source and opens its setup page. */
export function CreateAlertSourceSheet({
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
  const { data: presets = [] } = useQuery(
    trpc.alertSource.listPresets.queryOptions(undefined, { enabled: open }),
  );
  const create = useMutation(trpc.alertSource.create.mutationOptions());

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent>
        <FormSheetHeader>
          <FormSheetTitle>Create alert source</FormSheetTitle>
          <FormSheetDescription>
            A source gets its own URL for your tool to send its alerts to.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormAlertSource
            id="alert-source-create-form"
            presets={presets}
            onSubmit={async (values) => {
              const source = await create.mutateAsync({
                name: values.name,
                kind: values.kind,
              });
              await queryClient.invalidateQueries({
                queryKey: trpc.alertSource.list.queryKey(),
              });
              setOpen(false);
              if (source) router.push(`/on-call/sources/${source.id}`);
            }}
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="alert-source-create-form">
            Create
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
