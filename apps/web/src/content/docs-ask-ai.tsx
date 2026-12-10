"use client";

import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import {
  AskAiAvatar,
  AskAiAvatars,
  AskAiCopyButton,
} from "@/components/content/docs/ask-ai";
import {
  NavListHeading,
  NavListSection,
} from "@/components/content/site/nav-list";
import { useTRPC } from "@/lib/trpc/client";

import { askAiAgents, buildAskAiPrompt } from "./ask-ai";

export function DocsAskAi({ title }: { title?: string }) {
  const pathname = usePathname();
  const { copy, isCopied } = useCopyToClipboard();
  const trpc = useTRPC();
  const track = useMutation(trpc.track.contentCopied.mutationOptions());

  const onCopy = async () => {
    const ok = await copy(buildAskAiPrompt({ path: pathname, title }), {
      successMessage: "Prompt copied to clipboard",
      withToast: true,
    });
    if (ok) track.mutate({ kind: "prompt", path: pathname });
  };

  return (
    <NavListSection>
      <NavListHeading>Have a question?</NavListHeading>
      <AskAiCopyButton onClick={onCopy}>
        <AskAiAvatars>
          {askAiAgents.map(({ name, icon }) => (
            <AskAiAvatar key={name} icon={icon} />
          ))}
        </AskAiAvatars>
        {isCopied ? "Prompt copied" : "Copy prompt"}
      </AskAiCopyButton>
    </NavListSection>
  );
}
