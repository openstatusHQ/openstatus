"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { apiKeySettableScopes } from "@openstatus/db/src/schema/api-keys/constants";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { Calendar } from "@openstatus/ui/components/ui/calendar";
import { DialogFooter } from "@openstatus/ui/components/ui/dialog";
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
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { isTRPCClientError } from "@trpc/client";
import { format, parse } from "date-fns";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  DatePickerButton,
  DatePickerContent,
} from "@/components/common/picker/date-picker";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  type ScopePresetOption,
  ScopePicker,
} from "@/components/forms/api-scopes/picker";

const presets: ScopePresetOption[] = [
  {
    id: "read",
    label: "Read only",
    description: "View everything, change nothing.",
  },
  {
    id: "draft",
    label: "Draft",
    description:
      "For agents. Nothing reaches a status page or a subscriber until a person publishes it.",
  },
  {
    id: "write",
    label: "Read & write",
    description: "Full access for CI/CD, Terraform and setup agents.",
  },
];

export const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().optional(),
  expiresAt: z.string().optional(),
  scopes: z
    .array(z.enum(apiKeySettableScopes))
    .min(1, "Pick at least one scope"),
});

export type FormValues = z.infer<typeof schema>;

interface ApiKeyFormProps {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
  onCancel?: () => void;
  submitDisabled?: boolean;
}

export function ApiKeyForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitDisabled,
}: ApiKeyFormProps) {
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: defaultValues?.name ?? "",
      description: defaultValues?.description ?? "",
      expiresAt: defaultValues?.expiresAt ?? "",
      // Draft by default: agents are the common case, CI picks write.
      scopes: defaultValues?.scopes ?? ["draft"],
    },
  });

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Creating...",
          success: () => "Created",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return "Failed to create API key";
          },
        });
        await promise;
        form.reset();
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <Stack gap="4">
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
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description</FormLabel>
                <FormControl>
                  <Textarea
                    placeholder="Used for production deployment"
                    rows={3}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="scopes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Access</FormLabel>
                <FormControl>
                  <ScopePicker
                    value={field.value}
                    onChange={field.onChange}
                    presets={presets}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="expiresAt"
            render={({ field }) => (
              <FormCardItem layout="column">
                <FormLabel>Expiration date</FormLabel>
                <Popover modal>
                  <FormControl>
                    <PopoverTrigger asChild>
                      <DatePickerButton empty={!field.value}>
                        {field.value
                          ? format(
                              parse(field.value, "yyyy-MM-dd", new Date()),
                              "PPP",
                            )
                          : "Pick a date"}
                      </DatePickerButton>
                    </PopoverTrigger>
                  </FormControl>
                  <DatePickerContent>
                    <Calendar
                      mode="single"
                      selected={
                        field.value
                          ? parse(field.value, "yyyy-MM-dd", new Date())
                          : undefined
                      }
                      onSelect={(date) => {
                        if (!date) {
                          field.onChange("");
                          return;
                        }
                        field.onChange(format(date, "yyyy-MM-dd"));
                      }}
                      disabled={(date) => {
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);
                        const compareDate = new Date(date);
                        compareDate.setHours(0, 0, 0, 0);
                        return compareDate < today;
                      }}
                      initialFocus
                    />
                  </DatePickerContent>
                </Popover>
                <FormDescription>
                  Leave empty if the key should never expire.
                </FormDescription>
                <FormMessage />
              </FormCardItem>
            )}
          />
          <DialogFooter>
            <Button variant="outline" type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending || submitDisabled}>
              Create
            </Button>
          </DialogFooter>
        </Stack>
      </FormRoot>
    </Form>
  );
}
