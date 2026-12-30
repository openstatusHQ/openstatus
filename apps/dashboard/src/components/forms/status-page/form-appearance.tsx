import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, System, Dark, Light } from "@openstatus/icons";
import type { ThemeKey } from "@openstatus/theme-store";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { isTRPCClientError } from "@trpc/client";
import Link from "next/link";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  FormCardItem,
  FormRoot,
  SelectTriggerFull,
} from "@/components/content/form/layout";
import { ThemePickerPopover } from "@/components/forms/status-page/theme-picker";

const schema = z.object({
  forceTheme: z.enum(["light", "dark", "system"]),
  configuration: z.object({
    theme: z.string(),
  }),
});

type FormValues = z.infer<typeof schema>;

export function FormAppearance({
  defaultValues,
  onSubmit,
}: {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      forceTheme: "system",
    },
  });

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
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
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="appearance">
          <FormCardHeader>
            <FormCardTitle>Appearance</FormCardTitle>
            <FormCardDescription>
              Forced theme will override the user&apos;s preference.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="forceTheme"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mode</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTriggerFull>
                        <SelectValue placeholder="Select a theme" />
                      </SelectTriggerFull>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="light">
                        <Stack direction="row" align="center" gap="2">
                          <Icon icon={Light} />
                          <Text>Light</Text>
                        </Stack>
                      </SelectItem>
                      <SelectItem value="dark">
                        <Stack direction="row" align="center" gap="2">
                          <Icon icon={Dark} />
                          <Text>Dark</Text>
                        </Stack>
                      </SelectItem>
                      <SelectItem value="system">
                        <Stack direction="row" align="center" gap="2">
                          <Icon icon={System} />
                          <Text>System</Text>
                        </Stack>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                  <FormDescription>
                    Override the user&apos;s preference.
                  </FormDescription>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="configuration.theme"
              render={({ field }) => (
                <FormCardItem shrink>
                  <FormLabel>Style</FormLabel>
                  <ThemePickerPopover
                    value={field.value as ThemeKey}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                  <FormDescription>Choose a theme to apply.</FormDescription>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Your user will still be able to change the mode via the theme
              toggle.
            </FormCardFooterInfo>
            <Stack direction="row" align="center" gap="2">
              <Button size="sm" type="button" variant="ghost" asChild>
                <Link
                  href="https://themes.openstatus.dev"
                  rel="noreferrer"
                  target="_blank"
                >
                  View theme explorer <ArrowUpRight />
                </Link>
              </Button>
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            </Stack>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
