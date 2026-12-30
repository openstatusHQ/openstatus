"use client";

import { Check, Copy, Hide, Show } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useState } from "react";
import { toast } from "sonner";

import { type MaskVisible, maskValue } from "@/lib/mask";
import { cn } from "@/lib/utils";

/**
 * A value shown as dots until revealed, muted and mono like `TableCellText clamp`.
 * The eye and copy buttons show on row hover or focus and always on touch.
 */
export function TableCellSecret({
  value,
  visible = "none",
  count = 4,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  value: string;
  /** Which end of the value stays readable while masked. */
  visible?: MaskVisible;
  count?: number;
}) {
  const [revealed, setRevealed] = useState(false);
  const { copy, isCopied } = useCopyToClipboard();

  return (
    <div
      data-slot="table-cell-secret"
      data-revealed={revealed}
      className={cn(
        "group/secret flex w-full max-w-80 min-w-40 items-center gap-1",
        className,
      )}
      {...props}
    >
      <span
        data-slot="table-cell-secret-value"
        className="text-muted-foreground min-w-0 truncate font-mono"
        title={revealed ? value : undefined}
      >
        {revealed ? value : maskValue(value, { visible, count })}
      </span>
      {/* the negative margin keeps the buttons inside the text's line height, so the row never grows */}
      <span className="-my-0.5 flex shrink-0 items-center opacity-0 transition-opacity duration-150 ease-out group-focus-within/secret:opacity-100 group-hover/row:opacity-100 group-hover/secret:opacity-100 group-data-[revealed=true]/secret:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100">
        <TooltipProvider>
          <SecretButton
            data-slot="table-cell-secret-toggle"
            label={revealed ? "Hide value" : "Show value"}
            aria-pressed={revealed}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? <Hide /> : <Show />}
          </SecretButton>
          <SecretButton
            data-slot="table-cell-secret-copy"
            label={isCopied ? "Copied" : "Copy value"}
            aria-label="Copy value"
            onClick={async () => {
              const copied = await copy(value, { withToast: true });
              if (!copied) toast.error("Failed to copy value");
            }}
          >
            {isCopied ? <Check /> : <Copy />}
          </SecretButton>
        </TooltipProvider>
      </span>
    </div>
  );
}

function SecretButton({
  label,
  onClick,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size"> & {
  label: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          className="text-muted-foreground size-6 [&_svg:not([class*='size-'])]:size-3.5"
          onClick={(event) => {
            // a clickable row must not also handle this click
            event.stopPropagation();
            onClick?.(event);
          }}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
