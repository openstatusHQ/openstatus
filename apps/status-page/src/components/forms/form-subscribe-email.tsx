"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { RouterOutputs } from "@openstatus/api";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { Form } from "@openstatus/ui/components/ui/form";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { isTRPCClientError } from "@trpc/client";
import { useExtracted } from "next-intl";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCheckboxGroup,
  FormCheckboxItem,
  FormLabelHidden,
  FormOptionsBox,
  FormRoot,
} from "@/components/content/form/fields";
import {
  StatusBlankContainer,
  StatusBlankDescription,
  StatusBlankTitle,
} from "@/components/content/status/blank";

type Page = NonNullable<RouterOutputs["statusPage"]["get"]>;

const schema = z.object({
  email: z.email(),
  subscribeComponents: z.boolean(),
  pageComponents: z.array(z.number().int().positive()),
});

export type FormValues = z.infer<typeof schema>;

export function FormSubscribeEmail({
  page,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit" | "className" | "style"> & {
  onSubmit: (values: FormValues) => Promise<void>;
  onSubmitCallback?: () => void;
  page?: Page | null;
}) {
  const t = useExtracted();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      subscribeComponents: false,
      pageComponents: [],
    },
  });
  const [isPending, startTransition] = useTransition();

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: t("Subscribing..."),
          success: t("Subscribed"),
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return t("Failed to subscribe");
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
      <FormRoot stacked onSubmit={form.handleSubmit(submitAction)} {...props}>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabelHidden>{t("Email")}</FormLabelHidden>
              <FormControl>
                <Input placeholder="subscribe@me.com" {...field} />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="subscribeComponents"
          render={({ field }) => (
            <FormCheckboxItem>
              <FormControl>
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
              <FormLabel>{t("Subscribe to specific components")}</FormLabel>
            </FormCheckboxItem>
          )}
        />
        {form.watch("subscribeComponents") && (
          <FormOptionsBox>
            {page?.trackers && page.trackers.length > 0 ? (
              page.trackers.map((tracker) => {
                if (tracker.type === "group") {
                  const groupIds = tracker.components.map((c) => c.id);
                  return (
                    <FormCheckboxGroup key={tracker.groupId}>
                      <FormField
                        control={form.control}
                        name="pageComponents"
                        render={({ field }) => {
                          const allChecked = groupIds.every((id) =>
                            field.value?.includes(id),
                          );
                          const someChecked = groupIds.some((id) =>
                            field.value?.includes(id),
                          );
                          return (
                            <FormCheckboxItem>
                              <FormControl>
                                <Checkbox
                                  checked={
                                    allChecked
                                      ? true
                                      : someChecked
                                        ? "indeterminate"
                                        : false
                                  }
                                  onCheckedChange={(checked) => {
                                    const value = field.value ?? [];
                                    if (checked) {
                                      field.onChange([
                                        ...new Set([...value, ...groupIds]),
                                      ]);
                                    } else {
                                      field.onChange(
                                        value.filter(
                                          (id) => !groupIds.includes(id),
                                        ),
                                      );
                                    }
                                  }}
                                />
                              </FormControl>
                              <FormLabel>{tracker.groupName}</FormLabel>
                            </FormCheckboxItem>
                          );
                        }}
                      />
                      {tracker.components.map((component) => (
                        <FormField
                          key={component.id}
                          control={form.control}
                          name="pageComponents"
                          render={({ field }) => (
                            <FormCheckboxItem indent="nested">
                              <FormControl>
                                <Checkbox
                                  checked={field.value?.includes(component.id)}
                                  onCheckedChange={(checked) => {
                                    const value = field.value ?? [];
                                    if (checked) {
                                      field.onChange([...value, component.id]);
                                    } else {
                                      field.onChange(
                                        value.filter(
                                          (id) => id !== component.id,
                                        ),
                                      );
                                    }
                                  }}
                                />
                              </FormControl>
                              <FormLabel>{component.name}</FormLabel>
                            </FormCheckboxItem>
                          )}
                        />
                      ))}
                    </FormCheckboxGroup>
                  );
                }
                return (
                  <FormField
                    key={tracker.component.id}
                    control={form.control}
                    name="pageComponents"
                    render={({ field }) => (
                      <FormCheckboxItem>
                        <FormControl>
                          <Checkbox
                            checked={field.value?.includes(
                              tracker.component.id,
                            )}
                            onCheckedChange={(checked) => {
                              const value = field.value ?? [];
                              if (checked) {
                                field.onChange([
                                  ...value,
                                  tracker.component.id,
                                ]);
                              } else {
                                field.onChange(
                                  value.filter(
                                    (id) => id !== tracker.component.id,
                                  ),
                                );
                              }
                            }}
                          />
                        </FormControl>
                        <FormLabel>{tracker.component.name}</FormLabel>
                      </FormCheckboxItem>
                    )}
                  />
                );
              })
            ) : (
              <StatusBlankContainer>
                <StatusBlankTitle>
                  {t("No components to subscribe to")}
                </StatusBlankTitle>
                <StatusBlankDescription>
                  {t("This page has no components to subscribe to.")}
                </StatusBlankDescription>
              </StatusBlankContainer>
            )}
          </FormOptionsBox>
        )}
      </FormRoot>
    </Form>
  );
}
