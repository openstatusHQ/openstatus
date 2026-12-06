"use client";

import { Info } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";

import { Code } from "@/components/common/code";
import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import {
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { Section } from "@/components/content/layout/section";
import { useTRPC } from "@/lib/trpc/client";

import { SlackIntegrationCard } from "./slack-card";

const messages = [
  {
    message:
      "@openstatus create an incident for the payment API – high latency detected.",
    description:
      "Open a new incident, then Approve or Approve & Notify subscribers.",
  },
  {
    message:
      "@openstatus keep the status page updated that we are still monitoring the issue.",
    description: "Update the status report to 'Monitoring'.",
  },
  {
    message: "@openstatus resolve the ongoing incident on my API status page.",
    description:
      "Close an active incident, then Approve or Approve & Notify subscribers.",
  },
  {
    message:
      "@openstatus schedule a maintenance window for my database next Friday from 2–3 PM.",
    description: "Plan downtime so subscribers are informed in advance.",
  },
];

const commands = [
  {
    command: "/openstatus subscribe <status-page-url>",
    description: "Subscribe this channel to a status page.",
  },
  {
    command: "/openstatus unsubscribe <status-page-url>",
    description: "Unsubscribe this channel from a status page.",
  },
  {
    command: "/openstatus subscriptions",
    description: "Show this channel's subscriptions.",
  },
];

export function Client() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: integrations } = useQuery(
    trpc.integrationRouter.list.queryOptions(),
  );
  const slack = integrations?.find((i) => i.name === "slack-agent");
  return (
    <SectionGroup>
      <Section id="slack-agent">
        <SectionHeader>
          <SectionTitle>Slack Agent</SectionTitle>
          <SectionDescription>
            Use our Slack agent to manage your status pages and incidents.{" "}
            <Link
              href="https://www.openstatus.dev/blog/openstatus-slack-agent"
              target="_blank"
              rel="noopener noreferrer"
            >
              Read more
            </Link>
            .
          </SectionDescription>
        </SectionHeader>
        {integrations ? (
          <SlackIntegrationCard
            locked={!workspace?.limits["slack-agent"]}
            integration={
              slack
                ? {
                    id: slack.id,
                    externalId: slack.externalId,
                    data: slack.data as { teamName?: string },
                    missingScopes: slack.missingScopes,
                  }
                : null
            }
          />
        ) : null}
      </Section>
      <Section id="messages">
        <SectionHeader>
          <SectionTitle>Messages</SectionTitle>
          <SectionDescription>
            Here are some examples of messages that the Slack agent can handle.
          </SectionDescription>
        </SectionHeader>
        <Note size="sm">
          <Info />
          Mention the @openstatus bot to trigger a response. This keeps threads
          clean without the bot spamming your team.
        </Note>
        <Stack as="ul" gap="2">
          {messages.map((message, i) => (
            <Stack as="li" gap="0.5" key={i}>
              <Text as="p" tone="muted" size="xs">
                {message.description}
              </Text>
              <Code>{message.message}</Code>
            </Stack>
          ))}
        </Stack>
      </Section>
      <Section id="commands">
        <SectionHeader>
          <SectionTitle>Commands</SectionTitle>
          <SectionDescription>
            Slash commands to manage which status pages notify this channel.
            Also useful for Slack Connect channels shared with customers.
          </SectionDescription>
        </SectionHeader>
        <Note size="sm">
          <Info />
          Subscribing also joins the bot to the channel. Private channels
          require /invite @openstatus first.
        </Note>
        <Stack as="ul" gap="2">
          {commands.map((command, i) => (
            <Stack as="li" gap="0.5" key={i}>
              <Text as="p" tone="muted" size="xs">
                {command.description}
              </Text>
              <Code>{command.command}</Code>
            </Stack>
          ))}
        </Stack>
      </Section>
    </SectionGroup>
  );
}
