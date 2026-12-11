"use client";

import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation } from "@tanstack/react-query";

import { useTRPC } from "@/lib/trpc/client";

export function AgentPromptCopy({ prompt }: { prompt: string }) {
  const { copy, isCopied } = useCopyToClipboard();
  const trpc = useTRPC();
  const track = useMutation(trpc.track.contentCopied.mutationOptions());

  const handleCopy = async () => {
    const ok = await copy(prompt, {
      successMessage: "Prompt copied",
      withToast: true,
    });
    if (ok) track.mutate({ kind: "prompt", path: window.location.pathname });
  };

  return (
    <button
      type="button"
      data-slot="agent-prompt-copy"
      className="text-foreground hover:bg-muted cursor-pointer font-mono transition-colors"
      onClick={handleCopy}
    >
      {isCopied ? "[prompt copied]" : "[copy prompt]"}
    </button>
  );
}
