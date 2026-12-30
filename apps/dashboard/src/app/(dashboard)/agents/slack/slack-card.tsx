"use client";

import { Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";

import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import { NoticeRow } from "@/components/content/notice-row";
import { useTRPC } from "@/lib/trpc/client";

const SERVER_URL =
  process.env.NODE_ENV === "production"
    ? "https://api.openstatus.dev"
    : "http://localhost:3000";

interface SlackIntegrationCardProps {
  locked?: boolean;
  integration: {
    id: number;
    externalId: string;
    data: { teamName?: string };
    missingScopes: string[];
  } | null;
}

export function SlackIntegrationCard({
  locked,
  integration,
}: SlackIntegrationCardProps) {
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const isConnected = !!integration;
  const needsReconnect = (integration?.missingScopes.length ?? 0) > 0;

  const deleteIntegration = useMutation(
    trpc.integrationRouter.deleteIntegration.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.integrationRouter.list.queryKey(),
        });
        router.refresh();
      },
    }),
  );

  const generateToken = useMutation(
    trpc.integrationRouter.generateInstallToken.mutationOptions({
      onSuccess: (data) => {
        window.location.href = `${SERVER_URL}/slack/install?token=${data.token}`;
      },
    }),
  );

  const linkedAccountsQuery = useQuery({
    ...trpc.slackUser.list.queryOptions(),
    enabled: isConnected,
  });
  const linkedAccounts = linkedAccountsQuery.data;

  const handleInstall = () => {
    generateToken.mutate();
  };

  const handleDisconnect = () => {
    if (!integration) return;
    deleteIntegration.mutate({ integrationId: integration.id });
  };

  return (
    <FormCard id="slack">
      {locked ? <FormCardUpgrade /> : null}
      <FormCardHeader>
        <Stack direction="row" align="center" gap="2">
          <FormCardTitle>Slack</FormCardTitle>
          {isConnected && <Badge variant="secondary">Connected</Badge>}
        </Stack>
        <FormCardDescription>
          Manage status reports directly from Slack. Mention the bot in a
          channel to create and update incidents.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        {isConnected ? (
          <Stack gap="2">
            <Text as="p" tone="muted" size="sm">
              Connected to{" "}
              <Text as="strong">
                {integration.data?.teamName ?? "Slack workspace"}
              </Text>
              . Only members with a linked Slack account can use it.
            </Text>
            {needsReconnect ? (
              <NoticeRow tone="warning">
                <Text tone="warning">
                  Reconnect Slack to enable incident channels.
                </Text>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleInstall}
                  disabled={generateToken.isPending}
                >
                  Reconnect
                </Button>
              </NoticeRow>
            ) : null}
            {linkedAccountsQuery.isPending ? (
              <Text as="p" tone="muted" size="sm">
                Loading linked accounts…
              </Text>
            ) : linkedAccountsQuery.isError ? (
              <Text as="p" tone="destructive" size="sm">
                Could not load linked accounts. Reload the page to try again.
              </Text>
            ) : linkedAccounts?.length ? (
              <Stack as="ul" gap="1">
                {linkedAccounts.map((account) => (
                  <Text
                    as="li"
                    key={account.id}
                    size="sm"
                    tone="muted"
                    font="mono"
                  >
                    Linked Slack user {account.slackUserId}
                  </Text>
                ))}
              </Stack>
            ) : (
              <Text as="p" tone="muted" size="sm">
                Your Slack account links itself the first time you use
                openstatus in Slack, when its email matches your openstatus
                email.
              </Text>
            )}
          </Stack>
        ) : (
          <Text as="p" tone="muted" size="sm">
            Connect your Slack workspace to get started.
          </Text>
        )}
      </FormCardContent>
      <FormCardFooter>
        <FormCardFooterInfo>
          Learn more about{" "}
          <Link
            href="https://www.openstatus.dev/blog/openstatus-slack-agent"
            rel="noreferrer"
            target="_blank"
          >
            Slack agent
          </Link>
          .
        </FormCardFooterInfo>
        {locked ? (
          <Button
            size="sm"
            data-track="paywall_viewed"
            data-limit="slack-agent"
            type="button"
            asChild
          >
            <NextLink href="/settings/billing?highlight=slack-agent#plans">
              <Lock />
              Upgrade
            </NextLink>
          </Button>
        ) : isConnected ? (
          <Button
            variant="destructive"
            size="sm"
            onClick={handleDisconnect}
            disabled={deleteIntegration.isPending}
          >
            {deleteIntegration.isPending ? "Disconnecting..." : "Disconnect"}
          </Button>
        ) : (
          <Button
            size="sm"
            onClick={handleInstall}
            disabled={generateToken.isPending}
          >
            {generateToken.isPending ? "Connecting..." : "Add to Slack"}
          </Button>
        )}
      </FormCardFooter>
    </FormCard>
  );
}
