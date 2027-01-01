import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { KbdGroup } from "@openstatus/ui/components/ui/kbd";
import { useQuery } from "@tanstack/react-query";
import {
  type DynamicToolUIPart,
  type ToolUIPart,
  type UITools,
  getToolName,
} from "ai";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import type { StatusVariant } from "@/components/common/status/dot";
import {
  ChangesTable,
  ChangesTableSkeleton,
} from "@/components/common/table/changes-table";
import {
  ChatToolCard,
  ChatToolCardBody,
  ChatToolCardFooter,
  ChatToolCardHeader,
  ChatToolChevron,
  ChatToolDisclosure,
  ChatToolDisclosureContent,
  ChatToolDisclosureTrigger,
  ChatToolJson,
  ChatToolKbd,
  ChatToolNote,
  ChatToolPanel,
  ChatToolStateDot,
  ChatToolSummarySkeleton,
  type ChatToolView,
  ChatToolViewToggle,
} from "@/components/content/chat/tool";
import { useModifierKey } from "@/lib/keyboard";
import { useTRPC } from "@/lib/trpc/client";

import { ChatDraftCard, toolDraftOf } from "./chat-draft-card";
import { useChatTool } from "./chat-tool-context";
import {
  renderToolDraft,
  renderToolResult,
  summarizeToolOutput,
  toolBeforeIdField,
} from "./tool-renderers";

// SDK tool-part state machine: input-streaming/-available → in-flight;
// approval-requested → HITL gate; approval-responded → about to execute;
// output-available/-error/-denied → terminal.

type ToolState = NonNullable<ToolUIPart["state"]>;

type Props = {
  part: ToolUIPart<UITools> | DynamicToolUIPart;
};

export function ChatToolPart({ part }: Props) {
  const toolName = getToolName(part);
  const { confirmTool, cancelTool } = useChatTool();

  if (part.state === "approval-requested" && part.approval?.id) {
    return (
      <ApprovalCard
        approvalId={part.approval.id}
        toolName={toolName}
        input={part.input}
        confirmTool={confirmTool}
        cancelTool={cancelTool}
      />
    );
  }

  // a call that saved a draft: the card is where it gets published
  const draft =
    part.state === "output-available" ? toolDraftOf(part.output) : null;
  if (draft) {
    return (
      <ChatDraftCard toolName={toolName} input={part.input} draft={draft} />
    );
  }

  return <ToolDisclosure part={part} toolName={toolName} />;
}

function ApprovalCard({
  approvalId,
  toolName,
  input,
  confirmTool,
  cancelTool,
}: {
  approvalId: string;
  toolName: string;
  input: unknown;
  confirmTool: (id: string) => void;
  cancelTool: (id: string, reason?: string) => void;
}) {
  const modifier = useModifierKey();
  const idField = toolBeforeIdField(toolName);
  const entityId = idField ? idFieldValue(input, idField) : undefined;
  const loadsBefore = entityId !== undefined;
  const trpc = useTRPC();
  // Fetched fresh for every card (a revert must not reuse the snapshot taken
  // before the change it reverts), then held still so the diff can't shift
  // under the user while the card is open.
  const beforeQuery = useQuery({
    ...trpc.chatSession.approvalBefore.queryOptions({
      toolName,
      ids: idField && entityId !== undefined ? { [idField]: entityId } : {},
    }),
    enabled: loadsBefore,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Without a snapshot (no loader, error, entity gone) the card falls back
  // to the proposed values only.
  const loading =
    loadsBefore && (beforeQuery.isPending || !beforeQuery.isFetchedAfterMount);
  const before = loading ? undefined : (beforeQuery.data ?? undefined);

  // Scope key handling to the card so batched approvals / popovers don't share a window listener.
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // An open popover (e.g. an entity hover card) already handled this key.
    if (e.defaultPrevented) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (!loading) confirmTool(approvalId);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelTool(approvalId);
    }
  };

  // While loading, the proposed-only rows give the skeleton its field names.
  const draft = renderToolDraft(toolName, input, before);
  // The id row drops once `before` lands (the header names the entity).
  const skeletonFields = draft
    ?.filter((row) => row.field !== idField)
    .map((row) => row.field);
  return (
    <ChatToolCard ref={cardRef} tabIndex={-1} onKeyDown={onKeyDown}>
      <ChatToolCardHeader>
        <ToolStateDot state="approval-requested" />
        <Text font="commit-mono" weight="medium">
          {toolName}
        </Text>
        {loading ? (
          <ChatToolSummarySkeleton />
        ) : before ? (
          <Text tone="muted" grow truncate>
            · {before.label}
          </Text>
        ) : null}
      </ChatToolCardHeader>
      <ChatToolCardBody>
        {loading ? (
          <ChangesTableSkeleton
            fields={skeletonFields?.length ? skeletonFields : [undefined]}
          />
        ) : draft && draft.length === 0 && before ? (
          <Text as="p" size="sm" tone="muted">
            No changes: these values are already set.
          </Text>
        ) : draft ? (
          <ChangesTable changes={draft} />
        ) : (
          <ChatToolJson capped>{JSON.stringify(input, null, 2)}</ChatToolJson>
        )}
      </ChatToolCardBody>
      <ChatToolCardFooter>
        <Button
          size="sm"
          variant="outline"
          onClick={() => cancelTool(approvalId)}
        >
          Cancel
          <ChatToolKbd>Esc</ChatToolKbd>
        </Button>
        <Button
          size="sm"
          disabled={loading}
          onClick={() => confirmTool(approvalId)}
        >
          Apply
          <KbdGroup>
            <ChatToolKbd onPrimary>{modifier}</ChatToolKbd>
            <ChatToolKbd onPrimary>↵</ChatToolKbd>
          </KbdGroup>
        </Button>
      </ChatToolCardFooter>
    </ChatToolCard>
  );
}

/**
 * The entity id (an integer, or a slug) from a tool input. The preview query is a GET, so only this
 * goes in its URL, never free-text fields that may carry secrets (monitor
 * headers, bodies).
 */
function idFieldValue(
  input: unknown,
  field: string,
): number | string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const value = (input as Record<string, unknown>)[field];
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : undefined;
  }
  // a slug; anything longer is not an id
  return typeof value === "string" && value.length <= 64 ? value : undefined;
}

function ToolDisclosure({
  part,
  toolName,
}: {
  part: ToolUIPart<UITools> | DynamicToolUIPart;
  toolName: string;
}) {
  const state: ToolState = part.state ?? "output-available";
  const rich = renderToolResult(toolName, part.input, part.output);
  const summary =
    summarizeToolOutput(toolName, part.output) ??
    (state === "output-denied" ? "Cancelled" : undefined);
  const [open, setOpen] = useState(false);
  // Gate the height animation behind a post-mount flag so a tool that mounts
  // already-open doesn't play the open animation on first paint.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [view, setView] = useState<ChatToolView>("rich");
  const showRich = rich !== undefined && view === "rich";

  return (
    <ChatToolDisclosure open={open} onOpenChange={setOpen}>
      <ChatToolDisclosureTrigger
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
      >
        <ToolStateDot state={state} />
        <Text font="commit-mono" weight="medium">
          {toolName}
        </Text>
        <Text tone="muted" grow truncate>
          {summary ? `· ${summary}` : null}
        </Text>
        {rich !== undefined ? (
          <ChatToolViewToggle view={view} onViewChange={setView} open={open} />
        ) : null}
        <ChatToolChevron open={open} />
      </ChatToolDisclosureTrigger>
      <ChatToolDisclosureContent animate={mounted}>
        {showRich ? (
          rich
        ) : (
          <>
            {part.input !== undefined ? (
              <ChatToolPanel label="Parameters">
                {formatBody(part.input)}
              </ChatToolPanel>
            ) : null}
            {part.output !== undefined ? (
              <ChatToolPanel label="Result">
                {formatBody(part.output)}
              </ChatToolPanel>
            ) : null}
          </>
        )}
        {part.state === "output-error" && part.errorText ? (
          <ChatToolNote tone="destructive">{part.errorText}</ChatToolNote>
        ) : null}
        {state === "output-denied" && part.approval?.reason ? (
          <ChatToolNote tone="muted">{part.approval.reason}</ChatToolNote>
        ) : null}
      </ChatToolDisclosureContent>
    </ChatToolDisclosure>
  );
}

function formatBody(body: unknown) {
  return typeof body === "string" ? body : JSON.stringify(body, null, 2);
}

const STATE_VARIANT: Partial<Record<ToolState, StatusVariant>> = {
  "output-error": "destructive",
  "output-available": "success",
  "approval-requested": "warning",
};

function ToolStateDot({ state }: { state: ToolState }) {
  const isLoading =
    state === "input-streaming" ||
    state === "input-available" ||
    state === "approval-responded";
  return <ChatToolStateDot variant={STATE_VARIANT[state]} pulse={isLoading} />;
}
