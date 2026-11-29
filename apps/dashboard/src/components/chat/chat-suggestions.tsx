import { ModelContextProtocolIcon } from "@openstatus/icons/brand";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";
import NextLink from "next/link";

import { NoteButton } from "@/components/common/note/note";
import {
  ChatIntro,
  ChatIntroAside,
  ChatIntroBadge,
  ChatIntroHeader,
  ChatIntroNote,
  ChatIntroSection,
  ChatSuggestionButton,
} from "@/components/content/chat/chat";
import {
  SectionDescription,
  SectionTitle,
} from "@/components/content/layout/section";
import { useTRPC } from "@/lib/trpc/client";

const SUGGESTIONS = [
  "List all my monitors",
  "Are any status reports unresolved?",
  "Draft a status report",
  "Schedule a maintenance window",
];

type Props = {
  onSelect: (text: string) => void;
};

export function ChatSuggestions({ onSelect }: Props) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const suggestions =
    workspace?.plan === "free"
      ? [...SUGGESTIONS, "Which pricing plan fits best to me?"]
      : SUGGESTIONS;

  return (
    <ChatIntro>
      <ChatIntroSection id="suggestions">
        <ChatIntroHeader>
          <SectionTitle>openstatus assistant</SectionTitle>
          <SectionDescription>
            Ask about your workspace, draft status reports, or debug your
            failing monitors.{" "}
            <ChatIntroAside>
              Test it out and share your feedback.
            </ChatIntroAside>{" "}
            <ChatIntroBadge>BETA</ChatIntroBadge>
          </SectionDescription>
        </ChatIntroHeader>
        <Stack direction="row" wrap align="center" justify="center" gap="2">
          {suggestions.map((s) => (
            <ChatSuggestionButton key={s} onClick={() => onSelect(s)}>
              {s}
            </ChatSuggestionButton>
          ))}
        </Stack>
      </ChatIntroSection>
      <ChatIntroSection id="connect-mcp">
        <ChatIntroNote>
          <ModelContextProtocolIcon />
          Prefer your own tools? Connect Claude Code, Cursor or ChatGPT to this
          workspace through the openstatus MCP server.
          <NoteButton variant="outline" size="sm" asChild>
            <NextLink href="/agents/mcp">Set up MCP</NextLink>
          </NoteButton>
        </ChatIntroNote>
      </ChatIntroSection>
    </ChatIntro>
  );
}
