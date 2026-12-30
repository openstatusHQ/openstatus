"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";

/** A status badge image; its tooltip shows the URL and copies it on click. */
export function BadgePreview({ src }: { src: string }) {
  const { copy } = useCopyToClipboard();
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger className="align-middle">
          <img className="h-5 rounded-sm border" src={src} alt="badge" />
        </TooltipTrigger>
        <TooltipContent
          className="cursor-pointer"
          side="left"
          onClick={() => copy(src, { withToast: true })}
        >
          {src}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** A page's favicon at 16px. */
export function FaviconPreview({ src }: { src: string }) {
  return (
    <div
      data-slot="favicon-preview"
      className="bg-muted size-4 overflow-hidden rounded border"
    >
      <img src={src} alt="favicon" />
    </div>
  );
}
