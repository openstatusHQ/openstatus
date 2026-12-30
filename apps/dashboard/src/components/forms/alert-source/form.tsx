"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useEffect, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormCardContent } from "@/components/content/form/card";
import { FormFooterAction } from "@/components/content/form/fields";
import { FormRoot } from "@/components/content/form/layout";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
import { errorMessage } from "@/lib/trpc/error";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(256),
  kind: z.string().min(1, "Pick a kind."),
});

export type FormValues = z.infer<typeof schema>;

export function FormAlertSource({
  presets,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  presets: { kind: string; label: string }[];
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", kind: "" },
  });

  const { setIsDirty } = useFormSheetDirty();
  const formIsDirty = form.formState.isDirty;
  useEffect(() => {
    setIsDirty(formIsDirty);
  }, [formIsDirty, setIsDirty]);

  const [supportOpen, setSupportOpen] = useState(false);

  function submitAction(values: FormValues) {
    if (isPending) return;
    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Creating...",
          success: "Source created",
          error: (error) => errorMessage(error, "Failed to create source"),
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <>
      <Form {...form}>
        <FormRoot onSubmit={form.handleSubmit(submitAction)} {...props}>
          <FormCardContent grid="1">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Production Alertmanager" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="kind"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Kind</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger size="sm">
                        <SelectValue placeholder="Select a kind" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {presets.map((preset) => (
                        <SelectItem key={preset.kind} value={preset.kind}>
                          {preset.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    What sends the alerts. It is part of the URL and cannot be
                    changed later. Missing a tool?{" "}
                    <FormFooterAction
                      type="button"
                      onClick={() => setSupportOpen(true)}
                    >
                      Contact us
                    </FormFooterAction>
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormCardContent>
        </FormRoot>
      </Form>
      {/* outside the form: a submit inside the dialog would otherwise bubble
          through the portal and create the source */}
      <FormDialogSupportContact
        open={supportOpen}
        onOpenChange={setSupportOpen}
        defaultValues={{
          type: "feature",
          message: "I'd like to send alerts from: ",
        }}
      />
    </>
  );
}
