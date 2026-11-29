"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { NotificationProvider } from "@openstatus/db/src/schema";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import {
  FormLabelLarge,
  ProviderBadge,
} from "@/components/content/form/monitor";
import {
  FormCheckboxItem,
  FormOptionLabel,
  FormSelectAll,
} from "@/components/content/form/parts";
import {
  EmptyStateContainer,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { config } from "@/data/notifications.client";

const schema = z.object({
  notifiers: z.array(z.number()),
});

type FormValues = z.infer<typeof schema>;

export function FormNotifiers({
  defaultValues,
  onSubmit,
  notifiers,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  notifiers: { id: number; name: string; provider: NotificationProvider }[];
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      notifiers: [],
    },
  });
  const watchNotifiers = form.watch("notifiers");
  const [isPending, startTransition] = useTransition();

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: () => "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return "Failed to save";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="notifications">
          <FormCardHeader>
            <FormCardTitle>Notifications</FormCardTitle>
            <FormCardDescription>
              Get notified when your monitor is degraded or down.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent>
            {notifiers.length > 0 ? (
              <FormField
                control={form.control}
                name="notifiers"
                render={() => (
                  <FormItem>
                    <Stack direction="row" align="center" justify="between">
                      <FormLabelLarge>List of Notifications</FormLabelLarge>
                      <FormSelectAll
                        allSelected={watchNotifiers.length === notifiers.length}
                        onClick={() => {
                          const allSelected = notifiers.every((item) =>
                            watchNotifiers.includes(item.id),
                          );

                          if (!allSelected) {
                            form.setValue(
                              "notifiers",
                              notifiers.map((item) => item.id),
                            );
                          } else {
                            form.setValue("notifiers", []);
                          }
                        }}
                      />
                    </Stack>
                    {notifiers.map((item) => (
                      <FormField
                        key={item.id}
                        control={form.control}
                        name="notifiers"
                        render={({ field }) => {
                          const provider = config[item.provider];
                          return (
                            <FormCheckboxItem key={item.id}>
                              <FormControl>
                                <Checkbox
                                  checked={
                                    field.value?.includes(item.id) || false
                                  }
                                  onCheckedChange={(checked) => {
                                    return checked
                                      ? field.onChange([
                                          ...field.value,
                                          item.id,
                                        ])
                                      : field.onChange(
                                          field.value?.filter(
                                            (value) => value !== item.id,
                                          ),
                                        );
                                  }}
                                />
                              </FormControl>
                              <FormOptionLabel>
                                {item.name}{" "}
                                <ProviderBadge icon={provider.icon}>
                                  {provider.label}
                                </ProviderBadge>
                              </FormOptionLabel>
                            </FormCheckboxItem>
                          );
                        }}
                      />
                    ))}
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <EmptyStateContainer>
                <EmptyStateTitle>No notifications</EmptyStateTitle>
              </EmptyStateContainer>
            )}
          </FormCardContent>
          <FormCardFooter>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
