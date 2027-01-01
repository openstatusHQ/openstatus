"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { toast } from "sonner";

import { ChangesTable } from "@/components/common/table/changes-table";
import {
  ChatToolCard,
  ChatToolCardBody,
  ChatToolCardFooter,
  ChatToolCardHeader,
  ChatToolJson,
  ChatToolStateDot,
} from "@/components/content/chat/tool";
import { useDraftActions } from "@/components/drafts/use-draft-actions";
import {
  draftCanNotify,
  draftExpiry,
  draftState,
  draftStateConfig,
} from "@/data/drafts.client";
import { useNow } from "@/hooks/use-now";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

import { renderToolDraft } from "./tool-renderers";

/** What a draftable tool returns when its call was stored as a draft. */
export type ToolDraft = { id: number; title: string; text: string };

export function toolDraftOf(output: unknown): ToolDraft | null {
  if (!output || typeof output !== "object") return null;
  const { state, draft } = output as { state?: unknown; draft?: unknown };
  if (state !== "draft" || !draft || typeof draft !== "object") return null;
  const { id, title, text } = draft as Record<string, unknown>;
  if (typeof id !== "number") return null;
  return {
    id,
    title: typeof title === "string" ? title : "",
    text: typeof text === "string" ? text : "",
  };
}

/**
 * The result of a tool call that saved a draft: what it would publish, and
 * the buttons that decide. The card follows the draft itself, so one that
 * was published or discarded elsewhere says so instead of offering to.
 */
// The two edit verbs store the row's id as `id`; their tools, and so the
// renderers, name it after the row.
const STORED_ID_FIELD: Record<string, string> = {
  "statusReport.update": "statusReportId",
  "maintenance.update": "maintenanceId",
};

function asToolInput(verb: string, stored: Record<string, unknown>) {
  const field = STORED_ID_FIELD[verb];
  if (!field) return stored;
  const { id, ...rest } = stored;
  return { ...rest, [field]: id };
}

export function ChatDraftCard({
  toolName,
  input,
  draft: saved,
}: {
  toolName: string;
  input: unknown;
  draft: ToolDraft;
}) {
  const trpc = useTRPC();
  const now = useNow(60_000);
  // gone (deleted after its retention) reads as settled: no buttons
  const { data: draft, isError } = useQuery({
    ...trpc.draft.get.queryOptions({ id: saved.id }),
    retry: false,
  });
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { publish, discard, isPending } = useDraftActions();

  // the tool input is what the model sent; an edit on the review screen wins
  const current = draft ? asToolInput(draft.verb, draft.input) : input;
  const changes = renderToolDraft(toolName, current);
  const state = draft ? draftState(draft) : isError ? "discarded" : "pending";
  const config = draftStateConfig[state];
  const expiry = draft ? draftExpiry(draft, now) : null;
  const notifies =
    draft !== undefined &&
    draftCanNotify(draft.verb) &&
    draft.input.notify === true &&
    workspace?.limits["status-subscribers"] === true;

  return (
    <ChatToolCard>
      <ChatToolCardHeader>
        <ChatToolStateDot variant={config.variant} />
        <Text font="commit-mono" weight="medium">
          {toolName}
        </Text>
        <Text tone="muted" grow truncate>
          · {isError ? "Draft no longer exists" : config.label}
          {state === "pending" && expiry ? `, ${expiry}` : null}
        </Text>
      </ChatToolCardHeader>
      <ChatToolCardBody>
        {changes ? (
          <ChangesTable changes={changes} />
        ) : (
          <ChatToolJson capped>{JSON.stringify(current, null, 2)}</ChatToolJson>
        )}
        {draft?.stale ? (
          <Text as="p" size="sm" tone="muted">
            What this draft acts on changed after it was saved. Review it before
            publishing.
          </Text>
        ) : null}
      </ChatToolCardBody>
      {draft && draft.status === "pending" ? (
        <ChatToolCardFooter>
          <Button
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={() =>
              discard.mutate(
                { id: draft.id },
                {
                  onSuccess: () => toast.success("Draft discarded"),
                  onError: (error) => toast.error(errorMessage(error)),
                },
              )
            }
          >
            Discard
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/drafts/${draft.id}`}>Review</Link>
          </Button>
          <Button
            size="sm"
            disabled={isPending || draft.expired || draft.stale}
            onClick={() =>
              publish.mutate(
                // what this card shows; an edit since is refused, then refetched
                { id: draft.id, version: draft.version },
                {
                  onSuccess: (result) =>
                    toast.success(
                      result?.notified
                        ? "Published, subscribers notified"
                        : "Published",
                    ),
                  onError: (error) =>
                    toast.error(errorMessage(error, "Failed to publish")),
                },
              )
            }
          >
            {notifies ? "Publish and notify" : "Publish"}
          </Button>
        </ChatToolCardFooter>
      ) : draft ? (
        <ChatToolCardFooter>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/drafts/${draft.id}`}>Open draft</Link>
          </Button>
        </ChatToolCardFooter>
      ) : null}
    </ChatToolCard>
  );
}
