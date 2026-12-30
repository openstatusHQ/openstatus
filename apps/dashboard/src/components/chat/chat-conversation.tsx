import { Text } from "@openstatus/ui/components/custom/text";
import { TextShimmer } from "@openstatus/ui/components/custom/text-shimmer";
import { type UIMessage, isToolUIPart } from "ai";
import { useEffect } from "react";

import { ChatThread } from "@/components/content/chat/chat";
import {
  Message,
  MessageContent,
  MessageMarkdown,
} from "@/components/content/chat/message";
import { scrollAppPageToEnd } from "@/hooks/use-app-page-scroller";
import { formatTimestamp } from "@/lib/formatter";

import { ChatToolPart } from "./chat-tool-part";

type Props = {
  messages: UIMessage[];
  status: "submitted" | "streaming" | "ready" | "error";
};

export function ChatConversation({ messages, status }: Props) {
  // No overflow container of its own: pin the page's scroller.
  useEffect(() => {
    scrollAppPageToEnd();
  }, [messages, status]);

  const last = messages[messages.length - 1];
  const lastIsEmptyAssistant =
    last != null && last.role === "assistant" && !hasAssistantContent(last);
  const showThinking =
    (status === "submitted" || status === "streaming") &&
    (last == null || last.role === "user" || lastIsEmptyAssistant);
  // Hide the empty assistant placeholder so the shimmer doesn't jump down when
  // the SDK appends the empty row before the first token arrives.
  const visibleMessages = lastIsEmptyAssistant
    ? messages.slice(0, -1)
    : messages;

  return (
    <ChatThread>
      {visibleMessages.map((m, mIdx) => {
        const createdAt = (m as { createdAt?: number }).createdAt;
        const tooltip =
          createdAt != null ? formatTimestamp(new Date(createdAt)) : undefined;
        return (
          // Older persisted rows can have `id: ""` (pre-`generateMessageId`).
          <Message key={m.id || `msg-${mIdx}`} from={m.role} title={tooltip}>
            <MessageContent>
              {(m.parts ?? []).map((part, idx) => {
                if (part.type === "text") {
                  if (m.role === "user") {
                    return (
                      <Text key={idx} wrap="pre">
                        {part.text}
                      </Text>
                    );
                  }
                  return (
                    <MessageMarkdown key={idx}>{part.text}</MessageMarkdown>
                  );
                }
                if (isToolUIPart(part)) {
                  return <ChatToolPart key={idx} part={part} />;
                }
                return null;
              })}
            </MessageContent>
          </Message>
        );
      })}
      {showThinking ? (
        <Text as="p">
          <TextShimmer>Thinking…</TextShimmer>
        </Text>
      ) : null}
    </ChatThread>
  );
}

function hasAssistantContent(m: UIMessage): boolean {
  if (m.role !== "assistant") return false;
  for (const part of m.parts ?? []) {
    if (
      part.type === "text" &&
      typeof (part as { text?: string }).text === "string" &&
      (part as { text: string }).text.length > 0
    ) {
      return true;
    }
    if (isToolUIPart(part)) {
      return true;
    }
  }
  return false;
}
