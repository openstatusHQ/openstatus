import { zodResolver } from "@hookform/resolvers/zod";
import {
  type pageAccessTypes,
  reachableSubscriptionChannels,
  type SubscriptionChannel,
  subscriptionChannels,
} from "@openstatus/db/src/schema/pages/constants";
import { Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { Form, FormField } from "@openstatus/ui/components/ui/form";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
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
import { CheckboxLabel } from "@/components/content/form/controls";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";

const CHANNELS: Record<SubscriptionChannel, string> = {
  email: "Email",
  "slack-feed": "Slack feed",
  rss: "RSS and Atom",
  json: "JSON",
};

type PageAccessType = (typeof pageAccessTypes)[number];

// Shown when the access type leaves channels out.
const ACCESS_NOTES: Partial<Record<PageAccessType, string>> = {
  "email-domain":
    "Only Email is available while access is limited to email domains: a feed reader cannot sign in.",
  "ip-restriction":
    "Slack feed is unavailable while access is limited to IP ranges: Slack fetches from its own servers. RSS and JSON readers must run inside an allowed range.",
};

const schema = z.object({
  subscriptionChannels: z.array(z.enum(subscriptionChannels)),
});

type FormValues = z.infer<typeof schema>;

export function FormSubscriptionChannels({
  accessType = "public",
  emailLocked,
  defaultValues,
  onSubmit,
}: {
  accessType?: PageAccessType;
  emailLocked?: boolean;
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      subscriptionChannels: [...subscriptionChannels],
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
        <FormCard id="subscription-channels">
          <FormCardHeader>
            <FormCardTitle>Subscription channels</FormCardTitle>
            <FormCardDescription>
              Choose how visitors can follow updates to your status page.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="1">
            <FormField
              control={form.control}
              name="subscriptionChannels"
              render={({ field }) => (
                <FormCardItem>
                  <Stack gap="2">
                    {subscriptionChannels.map((channel) => {
                      // A locked box keeps its stored state: what the page
                      // offers again once the plan or access type allows it.
                      const locked =
                        !reachableSubscriptionChannels[accessType].includes(
                          channel,
                        ) ||
                        (channel === "email" && emailLocked);
                      return (
                        <Stack
                          key={channel}
                          direction="row"
                          align="center"
                          gap="2"
                        >
                          <Checkbox
                            id={`channel-${channel}`}
                            checked={field.value.includes(channel)}
                            disabled={locked}
                            onCheckedChange={(checked) =>
                              field.onChange(
                                checked === true
                                  ? subscriptionChannels.filter(
                                      (c) =>
                                        c === channel ||
                                        field.value.includes(c),
                                    )
                                  : field.value.filter((c) => c !== channel),
                              )
                            }
                          />
                          <CheckboxLabel htmlFor={`channel-${channel}`}>
                            {CHANNELS[channel]}
                          </CheckboxLabel>
                        </Stack>
                      );
                    })}
                  </Stack>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              {[
                emailLocked
                  ? "Email subscriptions need a plan with subscribers."
                  : null,
                ACCESS_NOTES[accessType],
              ]
                .filter(Boolean)
                .join(" ") ||
                "Turning off Email stops visitors from signing up by email."}
            </FormCardFooterInfo>
            <Stack direction="row" align="center" gap="2">
              {emailLocked ? (
                <Button
                  data-track="paywall_viewed"
                  data-limit="status-subscribers"
                  type="button"
                  variant="outline"
                  asChild
                >
                  <NextLink href="/settings/billing?highlight=status-subscribers#plans">
                    <Lock />
                    Upgrade
                  </NextLink>
                </Button>
              ) : null}
              <Button type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            </Stack>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
