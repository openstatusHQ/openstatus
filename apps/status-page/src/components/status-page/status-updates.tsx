"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Inbox } from "@openstatus/icons";
import {
  StatusUpdates as BlockStatusUpdates,
  StatusUpdatesContent,
  StatusUpdatesJson,
  StatusUpdatesRss,
  StatusUpdatesSlack,
  StatusUpdatesTrigger,
} from "@openstatus/ui/components/blocks/status-updates";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import type { Button } from "@openstatus/ui/components/ui/button";
import { Separator } from "@openstatus/ui/components/ui/separator";
import {
  Tabs,
  TabsContent,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";
import { useState } from "react";

import {
  StatusUpdatesFormContent,
  StatusUpdatesFormSection,
  StatusUpdatesSubmit,
  StatusUpdatesSuccess,
  StatusUpdatesTabsList,
} from "@/components/content/status/updates";
import {
  FormSubscribeEmail,
  type FormValues,
} from "@/components/forms/form-subscribe-email";
import { getBaseUrl } from "@/lib/base-url";
import { createProtectedCookieKey } from "@/lib/protected";

type Page = NonNullable<RouterOutputs["statusPage"]["get"]>;

function getUpdateLink(
  type: "rss" | "json" | "atom",
  page?: Page | null,
  password?: string,
) {
  const baseUrl = getBaseUrl({
    slug: page?.slug,
    customDomain: page?.customDomain,
  });

  return `${baseUrl}/feed/${type}${
    page?.accessType === "password" && password
      ? `?pw=${encodeURIComponent(password)}`
      : ""
  }`;
}

interface StatusUpdatesProps extends Omit<
  React.ComponentProps<typeof Button>,
  "className" | "style"
> {
  page?: Page | null;
  onSubscribe?: (values: FormValues) => Promise<void> | void;
}

export function StatusUpdates({
  page,
  onSubscribe,
  ...props
}: StatusUpdatesProps) {
  const t = useExtracted();
  const [success, setSuccess] = useState(false);
  const params = useParams();
  const domain = typeof params.domain === "string" ? params.domain : "";
  // The password lives in the cookie this browser set at login — not in the
  // page payload, which intentionally omits it.
  const [password] = useCookieState(createProtectedCookieKey(domain));

  const types = page?.statusUpdateTypes ?? [];
  if (types.length === 0) return null;

  const rssUrl = getUpdateLink("rss", page, password);
  const atomUrl = getUpdateLink("atom", page, password);
  const jsonUrl = getUpdateLink("json", page, password);

  return (
    <BlockStatusUpdates>
      <StatusUpdatesTrigger {...props} />
      <StatusUpdatesContent>
        <Tabs defaultValue={types[0]}>
          <StatusUpdatesTabsList>
            {types.includes("email") ? (
              <TabsTrigger value="email">{t("Email")}</TabsTrigger>
            ) : null}
            {types.includes("slack-feed") ? (
              <TabsTrigger value="slack-feed">{t("Slack")}</TabsTrigger>
            ) : null}
            {types.includes("rss") ? (
              <TabsTrigger value="rss">{t("RSS")}</TabsTrigger>
            ) : null}
            {types.includes("json") ? (
              <TabsTrigger value="json">{t("JSON")}</TabsTrigger>
            ) : null}
          </StatusUpdatesTabsList>
          <StatusUpdatesFormContent value="email">
            {success ? (
              <SuccessMessage />
            ) : (
              <>
                <StatusUpdatesFormSection
                  description={t(
                    "Get email notifications whenever a report has been created or resolved",
                  )}
                >
                  <FormSubscribeEmail
                    id="email-form"
                    page={page}
                    onSubmit={async (values) => {
                      await onSubscribe?.(values);
                      setSuccess(true);
                    }}
                  />
                </StatusUpdatesFormSection>
                <Separator />
                <StatusUpdatesSubmit form="email-form">
                  {t("Subscribe")}
                </StatusUpdatesSubmit>
              </>
            )}
          </StatusUpdatesFormContent>
          <TabsContent value="rss">
            <StatusUpdatesRss rssUrl={rssUrl} atomUrl={atomUrl} />
          </TabsContent>
          <TabsContent value="json">
            <StatusUpdatesJson url={jsonUrl} />
          </TabsContent>
          <TabsContent value="slack-feed">
            <StatusUpdatesSlack rssUrl={rssUrl} />
          </TabsContent>
        </Tabs>
      </StatusUpdatesContent>
    </BlockStatusUpdates>
  );
}

function SuccessMessage() {
  const t = useExtracted();
  return (
    <StatusUpdatesSuccess>
      <Icon icon={Inbox} />
      <Text as="p" align="center" weight="medium">
        {t("Check your inbox!")}
      </Text>
      <Text as="p" tone="muted" align="center" size="sm">
        {t("Validate your email to receive updates and you are all set.")}
      </Text>
    </StatusUpdatesSuccess>
  );
}
