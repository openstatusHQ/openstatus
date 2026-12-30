"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";

import {
  ChatHistoryLabel,
  ChatHistoryLink,
  ChatHistoryMore,
  ChatHistoryPanel,
} from "@/components/content/chat/chat";
import { useAppPanel } from "@/components/content/layout/app-panel";
import { useTRPC } from "@/lib/trpc/client";

const MAX_VISIBLE = 5;

export function ChatHistory() {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.chatSession.list.queryOptions());
  const panel = useAppPanel();
  const sessions = data ?? [];
  const recent = sessions.slice(0, MAX_VISIBLE);
  const extra = Math.max(sessions.length - MAX_VISIBLE, 0);

  if (recent.length === 0) return null;

  return (
    <ChatHistoryPanel>
      <Stack direction="row" align="center" justify="between">
        <ChatHistoryLabel>Recent</ChatHistoryLabel>
      </Stack>
      <Stack as="ul" gap="2">
        {recent.map((s) => (
          <Text as="li" key={s.id}>
            <ChatHistoryLink href={`/chat/${s.id}`}>
              <Text truncate>{s.title}</Text>
              <Text font="commit-mono" tone="muted" size="xs" shrink={false}>
                {formatDistanceToNow(new Date(s.updatedAt), {
                  addSuffix: true,
                })}
              </Text>
            </ChatHistoryLink>
          </Text>
        ))}
      </Stack>
      {extra > 0 ? (
        <ChatHistoryMore onClick={() => !panel.open && panel.toggle()}>
          {extra} more {extra === 1 ? "conversation" : "conversations"}
        </ChatHistoryMore>
      ) : null}
    </ChatHistoryPanel>
  );
}
