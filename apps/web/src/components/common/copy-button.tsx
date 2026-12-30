"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { ButtonGroup } from "@openstatus/ui/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { cn } from "@openstatus/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/lib/trpc/client";

import { Caret } from "./caret";

export function CopyButton({
  className,
  copyText,
  buttonText = "copy",
  copiedText = "copied",
  ...props
}: React.ComponentProps<typeof Button> & {
  copyText: string;
  buttonText?: string;
  copiedText?: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();

  return (
    <Button
      variant="ghost"
      size="lg"
      className={cn("h-auto rounded-none px-3 py-2", className)}
      onClick={() => copy(copyText, { withToast: true })}
      {...props}
    >
      {isCopied ? `[${copiedText}]` : `[${buttonText}]`}
    </Button>
  );
}

export function CopyDropdownButton({
  className,
  flush,
  ...props
}: React.ComponentProps<typeof ButtonGroup> & {
  /** Drop the padding, where the parent row already has it. */
  flush?: boolean;
}) {
  const { copy, isCopied } = useCopyToClipboard();
  const [isMarkdownCopied, setIsMarkdownCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trpc = useTRPC();
  const track = useMutation(trpc.track.contentCopied.mutationOptions());

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const handleCopyLink = async () => {
    const ok = await copy(window.location.href, {
      successMessage: "Link copied to clipboard",
      withToast: true,
    });
    if (ok) track.mutate({ kind: "link", path: window.location.pathname });
  };

  const handleCopyMarkdown = async () => {
    try {
      // Safari only honors clipboard writes inside the click, so the fetch
      // goes in as a promise instead of awaiting it first.
      const item = new ClipboardItem({
        "text/plain": fetch(window.location.pathname, {
          headers: { Accept: "text/markdown" },
        })
          .then((r) => {
            if (!r.ok) throw new Error("Failed to fetch markdown");
            return r.text();
          })
          .then((text) => new Blob([text], { type: "text/plain" })),
      });

      await navigator.clipboard.write([item]);
      setIsMarkdownCopied(true);
      clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setIsMarkdownCopied(false), 3000);
      toast.success("Markdown copied to clipboard");
      track.mutate({ kind: "markdown", path: window.location.pathname });
    } catch (_error) {
      toast.error("Failed to copy markdown");
    }
  };

  return (
    <ButtonGroup
      className={cn("rounded-none border-none p-1", flush && "p-0", className)}
      {...props}
    >
      <Button
        variant="ghost"
        className="h-auto rounded-none px-3 py-2"
        onClick={handleCopyMarkdown}
      >
        {isMarkdownCopied ? "[markdown copied]" : "[copy markdown]"}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="group h-auto rounded-none px-3 py-2"
            aria-label="Copy dropdown"
          >
            <Caret />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-none"
          alignOffset={0}
          sideOffset={0}
        >
          <DropdownMenuGroup>
            <DropdownMenuItem
              className="rounded-none font-mono"
              onClick={handleCopyLink}
            >
              {isCopied ? "[link copied]" : "[copy link]"}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}
