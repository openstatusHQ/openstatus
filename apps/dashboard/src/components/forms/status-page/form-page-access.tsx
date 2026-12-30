"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Limits } from "@openstatus/db/src/schema/plan/schema";
import {
  ApiKey,
  Lock,
  Unlock,
  Restricted,
  ShieldUser,
} from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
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
import { Input } from "@openstatus/ui/components/ui/input";
import { Switch } from "@openstatus/ui/components/ui/switch";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import { useTransition } from "react";
import { type Resolver, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardContentUpgrade,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  FormRadioCard,
  FormRadioCardInput,
  FormRadioCardLabel,
  FormRadioCards,
} from "@/components/content/form/parts";

const accessTypeSchema = z.enum([
  "public",
  "password",
  "email-domain",
  "ip-restriction",
]);

const schema = z.object({
  accessType: accessTypeSchema,
  password: z.string().optional(),
  authEmailDomains: z
    .preprocess(
      (val: string[] | undefined) =>
        val
          ? String(val)
              .split(",")
              .map((domain) => domain.trim())
              .filter((domain) => domain.length > 0)
          : [],
      z.array(z.string()).optional(),
    )
    .optional(),
  allowedIpRanges: z
    .preprocess(
      (val: string[] | undefined) =>
        val
          ? String(val)
              .split(",")
              .map((range) => {
                const trimmed = range.trim();
                return trimmed && !trimmed.includes("/")
                  ? `${trimmed}/32`
                  : trimmed;
              })
              .filter((range) => range.length > 0)
          : [],
      z.array(z.cidrv4()).optional(),
    )
    .optional(),
  allowIndex: z.boolean().optional(),
});

type FormValues = z.infer<typeof schema>;

const ACCESS_TYPE_LIMIT = {
  public: undefined,
  password: "password-protection",
  "email-domain": "email-domain-protection",
  "ip-restriction": "ip-restriction",
} satisfies Record<z.infer<typeof accessTypeSchema>, keyof Limits | undefined>;

export function FormPageAccess({
  lockedMap,
  allowIndexLocked,
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  lockedMap?: Map<z.infer<typeof accessTypeSchema>, boolean>;
  allowIndexLocked?: boolean;
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    // zod v4 preprocess types input as `unknown`; runtime-validated by schema.
    resolver: zodResolver(schema) as Resolver<FormValues>,
    defaultValues: defaultValues ?? {
      accessType: "public",
      password: "",
      authEmailDomains: [],
      allowedIpRanges: [],
    },
  });
  const watchAccessType = form.watch("accessType");
  const locked = lockedMap?.get(watchAccessType);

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
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="page-access">
          <FormCardHeader>
            <FormCardTitle>Page access</FormCardTitle>
            <FormCardDescription>
              Enable protection for your status page. Choose between simple
              password, email domain authentication via magic link, or IP
              restriction.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent>
            <FormField
              control={form.control}
              name="accessType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Protection type</FormLabel>
                  <FormControl>
                    <FormRadioCards
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                      cols="4"
                    >
                      {[
                        { value: "public", icon: Unlock, label: "Public" },
                        { value: "password", icon: ApiKey, label: "Password" },
                        {
                          value: "email-domain",
                          icon: ShieldUser,
                          label: "Magic link (auth)",
                        },
                        {
                          value: "ip-restriction",
                          icon: Restricted,
                          label: "IP restriction",
                        },
                      ].map((type) => {
                        return (
                          <FormRadioCard key={type.value}>
                            <FormControl>
                              <FormRadioCardInput value={type.value} />
                            </FormControl>
                            <Icon icon={type.icon} tone="muted" />
                            <FormRadioCardLabel>
                              {type.label}
                            </FormRadioCardLabel>
                          </FormRadioCard>
                        );
                      })}
                    </FormRadioCards>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormCardContent>
          {watchAccessType && watchAccessType !== "public" ? (
            <FormCardSeparator />
          ) : null}
          {watchAccessType === "password" ? (
            <FormCardContent grid="3">
              {locked ? <FormCardContentUpgrade /> : null}
              <FormField
                control={form.control}
                name="password"
                disabled={locked}
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      Set a password to your status page to have a very basic
                      protection.
                    </FormDescription>
                  </FormCardItem>
                )}
              />
            </FormCardContent>
          ) : null}
          {watchAccessType === "email-domain" ? (
            <FormCardContent grid="3">
              {locked ? <FormCardContentUpgrade /> : null}
              <FormField
                control={form.control}
                name="authEmailDomains"
                disabled={locked}
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Email domains</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      Comma-separated list of email domains. Only emails from
                      these domains will be authenticated to access the status
                      page.
                    </FormDescription>
                  </FormCardItem>
                )}
              />
            </FormCardContent>
          ) : null}
          {watchAccessType === "ip-restriction" ? (
            <FormCardContent grid="3">
              {locked ? <FormCardContentUpgrade /> : null}
              <FormField
                control={form.control}
                name="allowedIpRanges"
                disabled={locked}
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Allowed IP ranges</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="192.168.1.0/24, 10.0.0.1"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      Comma-separated list of IPv4 CIDR ranges (we automatically
                      append /32 to single IPs). Single IPs are also accepted
                      (e.g. 203.0.113.5).
                    </FormDescription>
                  </FormCardItem>
                )}
              />
            </FormCardContent>
          ) : null}
          <FormCardSeparator />
          <FormCardContent grid="1">
            {allowIndexLocked ? <FormCardContentUpgrade /> : null}
            <FormField
              control={form.control}
              name="allowIndex"
              disabled={allowIndexLocked}
              render={({ field }) => (
                <FormCardItem layout="row">
                  <Stack gap="0.5">
                    <FormLabel>Allow search engine indexing</FormLabel>
                    <FormDescription>
                      {watchAccessType !== "public"
                        ? "Protected pages cannot be indexed by search engines."
                        : "Allow search engines to index your status page."}
                    </FormDescription>
                  </Stack>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={field.disabled}
                    />
                  </FormControl>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/status-page/#password"
                rel="noreferrer"
                target="_blank"
              >
                Protection
              </Link>
              .
            </FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit={ACCESS_TYPE_LIMIT[watchAccessType]}
                type="button"
                asChild
              >
                <NextLink
                  href={`/settings/billing?highlight=${ACCESS_TYPE_LIMIT[watchAccessType]}#plans`}
                >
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
