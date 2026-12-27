import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "@openstatus/icons";
import { type Locale, localeDetails, locales } from "@openstatus/locales";
import { GridItem } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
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
import NextLink from "next/link";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import {
  CheckboxLabel,
  CheckboxNested,
} from "@/components/content/form/controls";
import {
  FormCardItem,
  FormRoot,
  SelectTriggerFull,
} from "@/components/content/form/layout";

const AVAILABLE_LOCALES = locales.map((code) => ({
  value: code,
  label: localeDetails[code].name,
}));

const schema = z
  .object({
    defaultLocale: z.enum(locales),
    locales: z.array(z.enum(locales)).nullable(),
  })
  .refine(
    (data) => {
      if (data.locales) {
        return data.locales.includes(data.defaultLocale);
      }
      return true;
    },
    {
      message: "Default locale must be included in the enabled locales",
      path: ["defaultLocale"],
    },
  );

type FormValues = z.infer<typeof schema>;

export function FormLocale({
  defaultValues,
  onSubmit,
  locked,
}: {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  locked?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      defaultLocale: "en",
      locales: null,
    },
  });

  const selectedLocales = form.watch("locales");
  const isMultiLocaleEnabled = selectedLocales !== null;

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

  function toggleMultiLocale(enabled: boolean) {
    if (enabled) {
      const currentDefault = form.getValues("defaultLocale");
      form.setValue("locales", [currentDefault], { shouldValidate: true });
    } else {
      form.setValue("locales", null, { shouldValidate: true });
    }
  }

  function toggleLocale(locale: Locale, checked: boolean) {
    const current = form.getValues("locales") ?? [];
    const updated = checked
      ? [...current, locale]
      : current.filter((l) => l !== locale);

    // Don't allow removing all locales
    if (updated.length === 0) return;

    form.setValue("locales", updated, { shouldValidate: true });

    // If the default locale was removed, switch to the first remaining locale
    const currentDefault = form.getValues("defaultLocale");
    if (!updated.includes(currentDefault)) {
      form.setValue("defaultLocale", updated[0], { shouldValidate: true });
    }
  }

  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="locales">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Locales</FormCardTitle>
            <FormCardDescription>
              Configure which languages are available on your status page.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="defaultLocale"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Default locale</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTriggerFull>
                        <SelectValue placeholder="Select default locale" />
                      </SelectTriggerFull>
                    </FormControl>
                    <SelectContent>
                      {AVAILABLE_LOCALES.map((locale) => (
                        <SelectItem key={locale.value} value={locale.value}>
                          {locale.label} ({locale.value})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    The fallback language for your status page.
                  </FormDescription>
                  <FormMessage />
                </FormCardItem>
              )}
            />
            <GridItem span="full">
              <Stack gap="3">
                <Stack direction="row" align="center" gap="2">
                  <Checkbox
                    id="multi-locale"
                    checked={isMultiLocaleEnabled}
                    onCheckedChange={(checked) =>
                      toggleMultiLocale(checked === true)
                    }
                  />
                  <CheckboxLabel htmlFor="multi-locale" weight="medium">
                    Enable locale switcher
                  </CheckboxLabel>
                </Stack>
                {isMultiLocaleEnabled ? (
                  <CheckboxNested>
                    {AVAILABLE_LOCALES.map((locale) => (
                      <Stack
                        key={locale.value}
                        direction="row"
                        align="center"
                        gap="2"
                      >
                        <Checkbox
                          id={`locale-${locale.value}`}
                          checked={selectedLocales?.includes(locale.value)}
                          onCheckedChange={(checked) =>
                            toggleLocale(locale.value, checked === true)
                          }
                        />
                        <CheckboxLabel htmlFor={`locale-${locale.value}`}>
                          {locale.label} ({locale.value})
                        </CheckboxLabel>
                      </Stack>
                    ))}
                  </CheckboxNested>
                ) : null}
              </Stack>
            </GridItem>
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              When the locale switcher is enabled, visitors can choose their
              preferred language. Learn more about{" "}
              <Link href="https://www.openstatus.dev/docs/reference/status-page/#translations-i18n">
                Translations
              </Link>
              .
            </FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit="i18n"
                type="button"
                asChild
              >
                <NextLink href="/settings/billing?highlight=i18n#plans">
                  <Lock />
                  Upgrade
                </NextLink>
              </Button>
            ) : (
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            )}
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
