"use client";

import { Check, Copy, More } from "@openstatus/icons";
import { AlertDialogAction } from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  DropdownMenuContent,
  DropdownMenuLabel,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { Input } from "@openstatus/ui/components/ui/input";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { cn } from "@openstatus/ui/lib/utils";

/** Keeps the trigger's footprint when a row has no actions, so columns stay aligned. */
export function QuickActionsPlaceholder() {
  return (
    <span
      aria-hidden
      data-slot="quick-actions-placeholder"
      className="block size-7 shrink-0"
    />
  );
}

export function QuickActionsTrigger({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children">) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        // muted like the controls beside it, until hovered or open
        "text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground h-7 w-7",
        className,
      )}
      {...props}
    >
      <More />
      <span className="sr-only">Actions</span>
    </Button>
  );
}

export function QuickActionsContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent className={cn("w-36", className)} {...props}>
      <DropdownMenuLabel className="sr-only">Quick actions</DropdownMenuLabel>
      {children}
    </DropdownMenuContent>
  );
}

/** "Type `value` to confirm", with the value copyable; submits through the form id. */
export function QuickActionsConfirmForm({
  id,
  confirmationValue,
  value,
  onValueChange,
}: {
  id: string;
  confirmationValue: string;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { copy, isCopied } = useCopyToClipboard();
  return (
    <form id={id} className="space-y-1.5">
      <p className="text-muted-foreground text-sm">
        Type{" "}
        <Button
          variant="secondary"
          size="sm"
          type="button"
          // a long value wraps inside the dialog instead of widening it
          className="h-auto min-h-8 max-w-full py-1 text-left font-normal wrap-anywhere whitespace-normal [&_svg]:size-3"
          onClick={() => copy(confirmationValue, { withToast: false })}
        >
          {confirmationValue}
          {isCopied ? <Check /> : <Copy />}
        </Button>{" "}
        to confirm
      </p>
      <Input value={value} onChange={(e) => onValueChange(e.target.value)} />
    </form>
  );
}

export function QuickActionsDeleteAction({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogAction>) {
  return (
    <AlertDialogAction
      className={cn(
        "bg-destructive hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40 text-white shadow-xs",
        className,
      )}
      {...props}
    />
  );
}
