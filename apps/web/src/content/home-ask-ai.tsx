"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation } from "@tanstack/react-query";

import {
  AskAiBar,
  AskAiBarButton,
  AskAiBarLabel,
  AskAiBarLink,
} from "@/components/content/docs/ask-ai";
import { useTRPC } from "@/lib/trpc/client";

import { buildAskAiPrompt, type HandoffAgentId, handoffAgents } from "./ask-ai";

const PATH = "/";

export function HomeAskAi({ title }: { title?: string }) {
  const { copy, isCopied } = useCopyToClipboard();
  const trpc = useTRPC();
  const track = useMutation(trpc.track.contentCopied.mutationOptions());
  const prompt = buildAskAiPrompt({ path: PATH, title });

  const onHandoff = (agent: HandoffAgentId) =>
    track.mutate({ kind: "handoff", path: PATH, agent });

  const onCopy = async () => {
    const ok = await copy(prompt, {
      successMessage: "Prompt copied. Paste it into any AI.",
      withToast: true,
    });
    if (ok) track.mutate({ kind: "prompt", path: PATH });
  };

  return (
    <TooltipProvider>
      <AskAiBar>
        <AskAiBarLabel>Ask</AskAiBarLabel>
        {handoffAgents.map(({ id, name, icon, href }, i) => (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <AskAiBarLink
                href={href(prompt)}
                aria-label={`Ask ${name} about openstatus`}
                onClick={() => onHandoff(id)}
                icon={icon}
                first={i === 0}
              />
            </TooltipTrigger>
            <TooltipContent>Ask {name}</TooltipContent>
          </Tooltip>
        ))}
        <AskAiBarButton onClick={onCopy}>
          {isCopied ? "[prompt copied]" : "[copy prompt]"}
        </AskAiBarButton>
      </AskAiBar>
    </TooltipProvider>
  );
}
