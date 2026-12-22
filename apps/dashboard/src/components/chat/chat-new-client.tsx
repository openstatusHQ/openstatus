"use client";

import { useCallback, useMemo } from "react";

import {
  ChatBody,
  ChatEmpty,
  ChatLayout,
} from "@/components/content/chat/chat";

import { ChatConversation } from "./chat-conversation";
import { ChatErrorBanner } from "./chat-error-banner";
import { ChatErrorBoundary } from "./chat-error-boundary";
import { ChatHistory } from "./chat-history";
import { ChatPromptInput } from "./chat-prompt-input";
import { ChatSuggestions } from "./chat-suggestions";
import {
  type ChatToolContextValue,
  ChatToolProvider,
} from "./chat-tool-context";
import { useChatSession } from "./use-chat-session";

export function ChatNewClient() {
  const {
    messages,
    sendMessage,
    status,
    error,
    addToolApprovalResponse,
    stop,
  } = useChatSession({ sessionId: undefined });

  const onSubmit = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      sendMessage({ text });
    },
    [sendMessage],
  );

  const tool = useMemo<ChatToolContextValue>(
    () => ({
      confirmTool: (approvalId) =>
        addToolApprovalResponse({ id: approvalId, approved: true }),
      cancelTool: (approvalId, reason = "Cancelled by user.") =>
        addToolApprovalResponse({
          id: approvalId,
          approved: false,
          reason,
        }),
    }),
    [addToolApprovalResponse],
  );

  return (
    <ChatToolProvider value={tool}>
      <ChatLayout>
        <ChatBody>
          {messages.length === 0 ? (
            <ChatEmpty>
              <ChatSuggestions onSelect={onSubmit} />
              <ChatHistory />
            </ChatEmpty>
          ) : (
            <ChatErrorBoundary>
              <ChatConversation messages={messages} status={status} />
            </ChatErrorBoundary>
          )}
        </ChatBody>
        {error ? <ChatErrorBanner error={error} /> : null}
        <ChatPromptInput onSubmit={onSubmit} status={status} onStop={stop} />
      </ChatLayout>
    </ChatToolProvider>
  );
}
