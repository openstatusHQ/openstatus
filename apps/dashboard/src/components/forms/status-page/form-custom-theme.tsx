import { zodResolver } from "@hookform/resolvers/zod";
import { Collapse, Expand, Lock } from "@openstatus/icons";
import {
  type CustomTheme,
  formatThemeVars,
  generateThemeVarsTemplate,
  parseThemeVarsText,
  THEMES,
  type ThemeMode,
} from "@openstatus/theme-store";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { InlineCode } from "@/components/common/inline/code";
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
import { CodeTextarea } from "@/components/content/form/controls";
import { FormRoot } from "@/components/content/form/layout";

const MODES = ["light", "dark"] as const;

const modeText = z.string().superRefine((value, ctx) => {
  for (const message of parseThemeVarsText(value).errors) {
    ctx.addIssue({ code: "custom", message });
  }
});

const schema = z.object({ light: modeText, dark: modeText });

type FormValues = z.infer<typeof schema>;

export function FormCustomTheme({
  defaultValue,
  onSubmit,
  locked,
  themeKey,
}: {
  defaultValue?: CustomTheme | null;
  onSubmit: (values: { customTheme: CustomTheme }) => Promise<void>;
  locked?: boolean;
  themeKey?: string;
}) {
  const theme = THEMES[themeKey ?? "default"] ?? THEMES.default;
  const [mode, setMode] = useState<ThemeMode>("light");
  const [extended, setExtended] = useState(false);
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      light: formatThemeVars(defaultValue?.light),
      dark: formatThemeVars(defaultValue?.dark),
    },
  });

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit({
          customTheme: {
            light: parseThemeVarsText(values.light).vars,
            dark: parseThemeVarsText(values.dark).vars,
          },
        });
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
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction, (errors) => {
          // jump to the first tab with a validation error
          const errored = MODES.find((m) => errors[m]);
          if (errored) setMode(errored);
        })}
      >
        <FormCard id="custom-theme">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Custom theme</FormCardTitle>
            <FormCardDescription>
              Override the selected theme&apos;s CSS variables with your own
              values for light and dark mode.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent>
            <Tabs value={mode} onValueChange={(v) => setMode(v as ThemeMode)}>
              <Stack direction="row" align="center" justify="between">
                <TabsList>
                  <TabsTrigger value="light">Light</TabsTrigger>
                  <TabsTrigger value="dark">Dark</TabsTrigger>
                </TabsList>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExtended((v) => !v)}
                >
                  {extended ? <Collapse /> : <Expand />}
                  {extended ? "Collapse" : "Extend"}
                </Button>
              </Stack>
              {MODES.map((m) => (
                <TabsContent key={m} value={m}>
                  <FormField
                    control={form.control}
                    name={m}
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <CodeTextarea
                            placeholder={generateThemeVarsTemplate(theme, m)}
                            expanded={extended}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          One declaration per line, e.g.{" "}
                          <InlineCode variant="literal">
                            --primary: oklch(0.6 0.1 250);
                          </InlineCode>
                          . Leave empty to fall back to the theme.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </TabsContent>
              ))}
            </Tabs>
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Check out the supported CSS variables in the{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/status-page#custom-theme"
                rel="noreferrer"
                target="_blank"
              >
                status page reference
              </Link>
              .
            </FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit="custom-theme"
                type="button"
                asChild
              >
                <NextLink href="/settings/billing?highlight=custom-theme#plans">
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
