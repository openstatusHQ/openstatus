import { Info } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import NextLink from "next/link";

import { AgentPromptButton } from "@/components/common/button/agent-prompt-button";
import { Code } from "@/components/common/code";
import { InlineCode } from "@/components/common/inline/code";
import { Link } from "@/components/common/link/link";
import { Note, NoteButton } from "@/components/common/note/note";
import { TabsStack, TabsStackContent } from "@/components/common/tabs-stack";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { getQueryClient, trpc } from "@/lib/trpc/server";

const ENDPOINT = "https://api.openstatus.dev/mcp";

const clients = [
  {
    value: "claude-code",
    label: "Claude Code",
    description: (
      <>
        Add the server, then run <InlineCode>/mcp</InlineCode>, select{" "}
        <Text as="strong">openstatus</Text> and choose{" "}
        <Text as="strong">Authenticate</Text>. Your browser opens the consent
        screen.
      </>
    ),
    snippets: [
      {
        description: "OAuth (recommended)",
        code: `claude mcp add --transport http --scope user openstatus ${ENDPOINT}`,
      },
      {
        description: "API key (headless)",
        code: `claude mcp add --transport http --scope user openstatus ${ENDPOINT} --header "x-openstatus-key: os_..."`,
      },
    ],
  },
  {
    value: "claude",
    label: "Claude.ai / Desktop",
    description: (
      <>
        Open <Text as="strong">Settings</Text>,{" "}
        <Text as="strong">Connectors</Text>,{" "}
        <Text as="strong">Add custom connector</Text>, paste the URL and click{" "}
        <Text as="strong">Connect</Text>. Approve on the consent screen and
        enable the connector in the chat's tool picker.
      </>
    ),
    snippets: [
      { description: "Server URL", code: ENDPOINT },
      {
        description: "API key via mcp-remote (Claude Desktop only)",
        code: `{
  "mcpServers": {
    "openstatus": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "${ENDPOINT}",
        "--header",
        "x-openstatus-key: \${API_KEY}"
      ],
      "env": {
        "API_KEY": "os_..."
      }
    }
  }
}`,
      },
    ],
  },
  {
    value: "cursor",
    label: "Cursor",
    description: (
      <>
        Add the server to <InlineCode>.cursor/mcp.json</InlineCode> (project) or{" "}
        <InlineCode>~/.cursor/mcp.json</InlineCode> (global). Cursor shows it as{" "}
        <Text as="strong">Needs login</Text>; click it to run the OAuth flow.
      </>
    ),
    snippets: [
      {
        description: "OAuth (recommended)",
        code: `{
  "mcpServers": {
    "openstatus": {
      "url": "${ENDPOINT}"
    }
  }
}`,
      },
      {
        description: "API key",
        code: `{
  "mcpServers": {
    "openstatus": {
      "url": "${ENDPOINT}",
      "headers": { "x-openstatus-key": "os_..." }
    }
  }
}`,
      },
    ],
  },
  {
    value: "opencode",
    label: "opencode",
    description: (
      <>
        Add the server to <InlineCode>opencode.json</InlineCode>, then run{" "}
        <InlineCode>opencode mcp auth openstatus</InlineCode> to complete the
        OAuth flow.
      </>
    ),
    snippets: [
      {
        description: "OAuth (recommended)",
        code: `{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "openstatus": {
      "type": "remote",
      "url": "${ENDPOINT}",
      "enabled": true
    }
  }
}`,
      },
      {
        description: "API key",
        code: `{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "openstatus": {
      "type": "remote",
      "url": "${ENDPOINT}",
      "enabled": true,
      "headers": { "x-openstatus-key": "{env:OPENSTATUS_API_KEY}" },
      "oauth": false
    }
  }
}`,
      },
    ],
  },
  {
    value: "chatgpt",
    label: "ChatGPT",
    description: (
      <>
        Open <Text as="strong">Settings</Text>,{" "}
        <Text as="strong">Connectors</Text>, <Text as="strong">Create</Text>,
        enter the URL as the MCP server URL with <Text as="strong">OAuth</Text>{" "}
        authentication, and complete the consent screen.
      </>
    ),
    snippets: [{ description: "Server URL", code: ENDPOINT }],
  },
];

const prompts = [
  {
    description: "Check the health of a monitor before a release.",
    prompt: "How did the checkout API perform over the last 7 days?",
  },
  {
    description: "Draft an incident. The assistant asks before notifying.",
    prompt:
      "Create a status report on the API status page: elevated error rates on payments, status investigating.",
  },
  {
    description: "Update subscribers on an ongoing incident.",
    prompt:
      "Post an update that we identified the cause and a fix is rolling out.",
  },
  {
    description: "Plan downtime ahead of time.",
    prompt:
      "Schedule a maintenance window for the database next Friday from 2 to 3 PM UTC.",
  },
];

const tools = [
  {
    group: "Status pages",
    items: [
      "list_status_pages",
      "list_page_components",
      "create_status_page",
      "update_status_page",
      "add_page_component",
      "update_page_component",
      "create_component_group",
      "update_component_group",
    ],
  },
  {
    group: "Status reports",
    items: [
      "list_status_reports",
      "get_status_report",
      "create_status_report",
      "add_status_report_update",
      "update_status_report",
      "resolve_status_report",
      "update_status_report_update",
      "delete_status_report_update",
    ],
  },
  {
    group: "Maintenance",
    items: [
      "list_maintenances",
      "get_maintenance",
      "create_maintenance",
      "update_maintenance",
      "add_maintenance_update",
      "update_maintenance_update",
      "delete_maintenance_update",
    ],
  },
  {
    group: "Incidents",
    items: [
      "list_incidents",
      "get_incident",
      "declare_incident",
      "update_incident",
      "set_incident_status",
      "resolve_incident",
      "add_incident_note",
      "get_postmortem",
      "draft_postmortem",
      "approve_postmortem",
    ],
  },
  {
    group: "Playbooks",
    items: [
      "list_playbooks",
      "get_playbook",
      "create_playbook",
      "update_playbook",
    ],
  },
  {
    group: "Monitors",
    items: [
      "list_monitors",
      "get_monitor",
      "get_monitor_status",
      "get_monitor_summary",
      "list_response_logs",
      "get_response_log",
      "create_monitor",
      "update_monitor",
    ],
  },
  {
    group: "Workspace",
    items: [
      "get_workspace",
      "list_notifications",
      "list_private_locations",
      "list_audit_logs",
      "get_audit_log",
    ],
  },
  {
    group: "Webhooks",
    // the server registers these only with the flag on
    feature: "webhook-events" as const,
    items: [
      "list_event_types",
      "list_events",
      "get_event",
      "list_webhook_endpoints",
      "list_webhook_deliveries",
      "create_webhook_endpoint",
      "update_webhook_endpoint",
      "delete_webhook_endpoint",
      "replay_webhook_delivery",
      "send_webhook_test_event",
    ],
  },
  {
    group: "Content",
    items: [
      "search_docs",
      "get_doc_page",
      "search_content",
      "get_content_page",
    ],
  },
  {
    group: "Feedback",
    items: ["submit_feedback"],
  },
];

export default async function Page() {
  const workspace = await getQueryClient().fetchQuery(
    trpc.workspace.get.queryOptions(),
  );
  const visibleTools = tools.filter(
    (tool) => !tool.feature || workspace.features.includes(tool.feature),
  );

  return (
    <SectionGroup>
      <Section id="mcp-server">
        <SectionHeader>
          <SectionTitle>MCP Server</SectionTitle>
          <SectionDescription>
            Connect Claude, ChatGPT, Cursor or any Model Context Protocol client
            to read and manage your status pages, reports and maintenances, and
            search public openstatus.dev content, from a conversation.{" "}
            <Link href="https://www.openstatus.dev/docs/reference/mcp-server">
              Read more
            </Link>
            .
          </SectionDescription>
        </SectionHeader>
        <AgentPromptButton source="agents">
          Copy a prompt for your agent
        </AgentPromptButton>
        <Code>{ENDPOINT}</Code>
        <TabsStack defaultValue={clients[0].value}>
          <TabsList>
            {clients.map((client) => (
              <TabsTrigger key={client.value} value={client.value}>
                {client.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {clients.map((client) => (
            <TabsStackContent key={client.value} value={client.value}>
              <Text as="p" tone="muted" size="sm">
                {client.description}
              </Text>
              {client.snippets.map((snippet) => (
                <Stack gap="0.5" key={snippet.description}>
                  <Text as="p" tone="muted" size="xs">
                    {snippet.description}
                  </Text>
                  <Code>{snippet.code}</Code>
                </Stack>
              ))}
            </TabsStackContent>
          ))}
        </TabsStack>
      </Section>
      <Section id="authentication">
        <SectionHeader>
          <SectionTitle>Authentication</SectionTitle>
          <SectionDescription>
            OAuth is the default for interactive clients. Point the client at
            the endpoint with no header, sign in, pick the workspace and an
            access preset, and approve. Nothing to copy.
          </SectionDescription>
        </SectionHeader>
        <Note size="sm">
          <Info />
          <Text as="p">
            Every client you authorize via OAuth shows up under{" "}
            <Text as="strong">Settings &gt; Integrations</Text> as a connected
            app. Check which apps have access and revoke them at any time.
          </Text>
          <NoteButton variant="default" asChild>
            <NextLink href="/settings/integrations#connected-apps">
              View connected apps
            </NextLink>
          </NoteButton>
        </Note>
        <Text as="p" tone="muted" size="sm">
          For CI, cron jobs or agents running on a server, send an API key in
          the <InlineCode>x-openstatus-key</InlineCode> header instead. Create
          one under <Link href="/developers/api-keys">Developers</Link>. The
          key's scopes decide which tools the server exposes: read only, read
          &amp; write, or a custom set per resource.
        </Text>
      </Section>
      <Section id="prompts">
        <SectionHeader>
          <SectionTitle>Prompts</SectionTitle>
          <SectionDescription>
            Here are some examples of what you can ask once the server is
            connected.
          </SectionDescription>
        </SectionHeader>
        <Note size="sm">
          <Info />
          Publishing tools always ask whether to notify subscribers before they
          run. Nothing is sent without an explicit yes.
        </Note>
        <Stack as="ul" gap="2">
          {prompts.map((item) => (
            <Stack as="li" gap="0.5" key={item.prompt}>
              <Text as="p" tone="muted" size="xs">
                {item.description}
              </Text>
              <Code>{item.prompt}</Code>
            </Stack>
          ))}
        </Stack>
      </Section>
      <Section id="tools">
        <SectionHeader>
          <SectionTitle>Tools</SectionTitle>
          <SectionDescription>
            Workspace tools need the read or write scope of their resource;
            workspace and content tools work with any credential, audit log
            tools need Read only or Read & write. Use{" "}
            <Text as="strong">Custom</Text> to grant write access to some
            resources only. Audit log tools require the audit-log feature on
            your plan. Content tools search public openstatus.dev pages and
            carry no workspace data.
          </SectionDescription>
        </SectionHeader>
        <Stack as="ul" gap="2">
          {visibleTools.map((tool) => (
            <Stack as="li" gap="0.5" key={tool.group}>
              <Text as="p" tone="muted" size="xs">
                {tool.group}
              </Text>
              <Code>{tool.items.join("\n")}</Code>
            </Stack>
          ))}
        </Stack>
      </Section>
    </SectionGroup>
  );
}
