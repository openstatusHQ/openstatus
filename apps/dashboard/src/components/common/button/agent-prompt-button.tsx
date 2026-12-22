"use client";

import { Check, Copy } from "@openstatus/icons";
import {
  ClaudeIcon,
  CursorIcon,
  GeminiIcon,
  OpenAIIcon,
} from "@openstatus/icons/brand";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

import {
  type AgentPromptSource,
  useCopyAgentPrompt,
} from "@/hooks/use-copy-agent-prompt";

const agents = [
  { name: "Claude", icon: ClaudeIcon },
  { name: "OpenAI", icon: OpenAIIcon },
  { name: "Gemini", icon: GeminiIcon },
  { name: "Cursor", icon: CursorIcon },
];

export function AgentPromptButton({
  source,
  children,
  className,
  block,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  source: AgentPromptSource;
  /** Full width, and never squeezed in a column that scrolls. */
  block?: boolean;
}) {
  const { copyPrompt, isCopied } = useCopyAgentPrompt("setup", source);

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-slot="agent-prompt-button"
      className={cn("max-w-full gap-2", block && "w-full shrink-0", className)}
      onClick={copyPrompt}
      {...props}
    >
      <span className="flex items-center" aria-hidden="true">
        {agents.map(({ name, icon: Icon }) => (
          <span
            key={name}
            className="bg-background -ml-1.5 flex size-5 items-center justify-center rounded-full border first:ml-0"
          >
            <Icon className="size-3" />
          </span>
        ))}
      </span>
      {/* a narrow column truncates the label rather than the page scrolling */}
      <span
        className="min-w-0 truncate"
        title={typeof children === "string" ? children : undefined}
      >
        {children}
      </span>
      {isCopied ? (
        <Check className="text-muted-foreground ml-auto" />
      ) : (
        <Copy className="text-muted-foreground ml-auto" />
      )}
    </Button>
  );
}
