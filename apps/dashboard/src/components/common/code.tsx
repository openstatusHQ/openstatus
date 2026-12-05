"use client";

import { Check, Copy } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { cn } from "@openstatus/ui/lib/utils";

const CODE_TONE = {
  destructive:
    "border-border bg-background text-destructive max-h-40 overflow-auto",
} as const;

export function Code({
  children,
  className,
  fill,
  tone,
  ...props
}: React.ComponentProps<"pre"> & {
  /** As tall as its container. */
  fill?: boolean;
  /** `destructive` for an error message and stack, capped in height. */
  tone?: keyof typeof CODE_TONE;
}) {
  const { copy, isCopied } = useCopyToClipboard();

  return (
    <div className="relative">
      <pre
        className={cn(
          "bg-muted overflow-x-auto rounded-md border p-2 text-xs",
          fill && "h-full",
          tone && CODE_TONE[tone],
          className,
        )}
        {...props}
      >
        {children}
      </pre>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={isCopied ? "Copied" : "Copy to clipboard"}
        className="absolute top-1 right-1 size-6 p-1 backdrop-blur-md"
        onClick={() =>
          copy(children?.toString() ?? "", {
            withToast: false,
            timeout: 1000,
          })
        }
      >
        {isCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
      </Button>
    </div>
  );
}
