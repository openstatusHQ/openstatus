"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { NotificationProvider } from "@openstatus/db/src/schema";
import { Button } from "@openstatus/ui/components/ui/button";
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
import { OptionList } from "@/components/content/form/option-list";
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
                render={({ field }) => (
                  <FormItem>
                    <FormLabelLarge>List of notifications</FormLabelLarge>
                    <FormControl>
                      <OptionList
                        noun="notifications"
                        items={notifiers.map((item) => {
                          const provider = config[item.provider];
                          return {
                            id: item.id,
                            label: item.name,
                            badge: (
                              <ProviderBadge icon={provider.icon}>
                                {provider.label}
                              </ProviderBadge>
                            ),
                          };
                        })}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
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
            <Button size="sm" type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
