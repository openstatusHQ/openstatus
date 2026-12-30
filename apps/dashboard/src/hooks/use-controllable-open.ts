import { useState } from "react";

/** The open state of a dialog or sheet: the caller's when `open` is passed, else its own. */
export function useControllableOpen({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };
  return [controlledOpen ?? internalOpen, setOpen] as const;
}
