"use client";

import type { RouterOutputs } from "@openstatus/api";
import {
  type SettableScope,
  scopePresets,
} from "@openstatus/db/src/schema/api-keys/constants";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useMutation, useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import Link from "next/link";
import { useQueryStates } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";

import { InlineCode } from "@/components/common/inline/code";
import { SelectTriggerFull } from "@/components/content/form/layout";
import {
  AuthPanel,
  AuthPanelContent,
  AuthPanelDescription,
  AuthPanelHeader,
  AuthPanelNote,
  AuthPanelTitle,
} from "@/components/content/layout/auth-panel";
import { coversAll } from "@/components/forms/api-scopes/label";
import {
  type ScopePresetOption,
  ScopePicker,
} from "@/components/forms/api-scopes/picker";
import { useTRPC } from "@/lib/trpc/client";

import { searchParamsParsers } from "./search-params";

const presetOptions: ScopePresetOption[] = [
  {
    id: "draft",
    label: "Draft",
    description:
      "Prepare status reports and maintenances. A person publishes them.",
  },
  {
    id: "write",
    label: "Read & write",
    description: "Create and update monitors, status reports and more.",
  },
  {
    id: "read",
    label: "Read only",
    description: "List monitors, pages and incidents. Nothing changes.",
  },
];

// A client never gets more than it asked for: offer only presets the request covers.
function allowedPresets(requested: readonly SettableScope[]) {
  return presetOptions.filter((p) => coversAll(requested, scopePresets[p.id]));
}

// The page fetched the session server-side and hydrated it, so this query
// resolves from cache; the guard below only covers a stale or missing id.
export function Client() {
  const trpc = useTRPC();
  const [{ session: sessionId }] = useQueryStates(searchParamsParsers);
  const { data } = useQuery({
    ...trpc.oauth.getSession.queryOptions({ id: sessionId ?? "" }),
    enabled: Boolean(sessionId),
  });
  if (!sessionId || !data) return null;
  return <ConsentForm sessionId={sessionId} data={data} />;
}

function ConsentForm({
  sessionId,
  data,
}: {
  sessionId: string;
  data: RouterOutputs["oauth"]["getSession"];
}) {
  const trpc = useTRPC();
  const { clientName, clientOrigin, scope: requestedScope } = data.session;
  const { workspaces } = data;
  const presets = allowedPresets(requestedScope);
  const [workspaceId, setWorkspaceId] = useState<number | null>(
    workspaces[0]?.id ?? null,
  );
  // Default to Draft when the request covers it, else the first preset it
  // does, else exactly what was asked.
  const [scope, setScope] = useState<SettableScope[]>(() => [
    ...(presets[0] ? scopePresets[presets[0].id] : requestedScope),
  ]);

  const decide = useMutation(
    trpc.oauth.decide.mutationOptions({
      onSuccess: ({ redirectUrl }) => {
        window.location.assign(redirectUrl);
      },
      onError: (error) => {
        toast.error(
          isTRPCClientError(error) ? error.message : "Something went wrong",
        );
      },
    }),
  );

  const approve = () => {
    if (workspaceId === null) return;
    decide.mutate({ id: sessionId, approved: true, workspaceId, scope });
  };
  const deny = () => decide.mutate({ id: sessionId, approved: false });
  const pending = decide.isPending ? decide.variables?.approved : undefined;

  if (workspaces.length === 0) {
    return (
      <AuthPanel align="center">
        <AuthPanelTitle>Create your first workspace</AuthPanelTitle>
        <AuthPanelDescription>
          <Text as="strong">{clientName}</Text> needs a workspace to connect to.
          Create one, then start the connection again from your client.
        </AuthPanelDescription>
        <Stack direction="row" justify="center" gap="2">
          <Button asChild>
            <Link href="/onboarding">Create workspace</Link>
          </Button>
          <Button variant="outline" onClick={deny} disabled={decide.isPending}>
            Cancel
          </Button>
        </Stack>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel>
      <AuthPanelHeader>
        <AuthPanelTitle>Connect {clientName}</AuthPanelTitle>
        <AuthPanelDescription>
          <Text as="strong">{clientName}</Text> wants to access your openstatus
          workspace through the MCP server.
        </AuthPanelDescription>
        {clientOrigin ? (
          <Text as="p" font="commit-mono" tone="muted" size="xs">
            Verified app from <Text as="strong">{clientOrigin}</Text>
          </Text>
        ) : (
          <Text as="p" font="commit-mono" tone="muted" size="xs">
            Self-registered app. Check the name matches the client you are
            using.
          </Text>
        )}
      </AuthPanelHeader>
      <AuthPanelContent>
        <Grid gap="2">
          <Text as="label" htmlFor="workspace" size="sm" weight="medium">
            Workspace
          </Text>
          <Select
            value={workspaceId === null ? "" : String(workspaceId)}
            onValueChange={(value) => setWorkspaceId(Number(value))}
          >
            <SelectTriggerFull id="workspace">
              <SelectValue placeholder="Select a workspace" />
            </SelectTriggerFull>
            <SelectContent>
              {workspaces.map((ws) => (
                <SelectItem key={ws.id} value={String(ws.id)}>
                  {ws.slug}
                  {ws.name ? <Text tone="muted"> ({ws.name})</Text> : null}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Grid>
        <Grid gap="2">
          <Text as="p" id="oauth-scope-label" size="sm" weight="medium">
            Access
          </Text>
          <ScopePicker
            aria-labelledby="oauth-scope-label"
            value={scope}
            onChange={setScope}
            presets={presets}
            allowed={requestedScope}
          />
        </Grid>
        <Grid cols="2" gap="2">
          <Button variant="outline" onClick={deny} disabled={decide.isPending}>
            {pending === false ? "Cancelling…" : "Deny"}
          </Button>
          <Button
            onClick={approve}
            disabled={
              decide.isPending || workspaceId === null || scope.length === 0
            }
          >
            {pending === true ? "Connecting…" : "Approve"}
          </Button>
        </Grid>
      </AuthPanelContent>
      <AuthPanelNote>
        You can revoke this connection any time from{" "}
        <InlineCode>{"Settings > Integrations"}</InlineCode>.
      </AuthPanelNote>
    </AuthPanel>
  );
}
