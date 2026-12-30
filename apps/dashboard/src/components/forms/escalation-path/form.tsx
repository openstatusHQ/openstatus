"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Text } from "@openstatus/ui/components/custom/text";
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
import { RadioGroupItem } from "@openstatus/ui/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useEffect, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormCardContent } from "@/components/content/form/card";
import { FormRoot, SelectTriggerFull } from "@/components/content/form/layout";
import {
  OptionCard,
  OptionCardRadioGroup,
  OptionCardText,
} from "@/components/content/form/option-card";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import { TEMPLATES, TEMPLATE_IDS } from "@/lib/escalation-path/draft";
import { errorMessage } from "@/lib/trpc/error";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(256),
  template: z.enum(TEMPLATE_IDS),
  channel: z.string().min(1, "Pick a channel."),
});

export type FormValues = z.infer<typeof schema>;

export function FormEscalationPath({
  channels,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  channels: { id: number; name: string }[];
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", template: TEMPLATE_IDS[0], channel: "" },
  });

  // the first channel is the likely one: the form is a name and Create
  const first = channels[0]?.id;
  useEffect(() => {
    if (first !== undefined && form.getValues("channel") === "") {
      form.resetField("channel", { defaultValue: String(first) });
    }
  }, [first, form]);

  const { setIsDirty } = useFormSheetDirty();
  const formIsDirty = form.formState.isDirty;
  useEffect(() => {
    setIsDirty(formIsDirty);
  }, [formIsDirty, setIsDirty]);

  function submitAction(values: FormValues) {
    if (isPending) return;
    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Creating...",
          success: "Escalation path created",
          error: (error) =>
            errorMessage(error, "Failed to create escalation path"),
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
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
                  <Input placeholder="Production API" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="template"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Start from</FormLabel>
                <FormControl>
                  <OptionCardRadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                  >
                    {TEMPLATE_IDS.map((id) => (
                      <OptionCard key={id} htmlFor={`path-template-${id}`}>
                        <RadioGroupItem value={id} id={`path-template-${id}`} />
                        <OptionCardText>
                          <Text weight="medium">{TEMPLATES[id].label}</Text>
                          <Text size="xs" tone="muted">
                            {TEMPLATES[id].hint}
                          </Text>
                        </OptionCardText>
                      </OptionCard>
                    ))}
                  </OptionCardRadioGroup>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="channel"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Channel</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTriggerFull>
                      <SelectValue placeholder="Select a channel" />
                    </SelectTriggerFull>
                  </FormControl>
                  <SelectContent>
                    {channels.map((channel) => (
                      <SelectItem key={channel.id} value={String(channel.id)}>
                        {channel.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  {channels.length === 0
                    ? "Add a channel under Notifications first."
                    : "Who the path notifies. You can pick other channels for each step on the next page."}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
