"use client";

import { Check, Expand } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { CommandInput } from "@openstatus/ui/components/ui/command";
import {
  PopoverContent,
  PopoverTrigger,
} from "@openstatus/ui/components/ui/popover";
import { cn } from "@openstatus/ui/lib/utils";

export function ComboboxTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <PopoverTrigger asChild>
      <Button
        variant="outline"
        role="combobox"
        className={cn("w-full justify-between font-normal", className)}
        {...props}
      >
        <span className="truncate">{children}</span>
        <Expand className="opacity-50" />
      </Button>
    </PopoverTrigger>
  );
}

export function ComboboxContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return <PopoverContent className={cn("p-0", className)} {...props} />;
}

export function ComboboxInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandInput>) {
  return <CommandInput className={cn("h-9", className)} {...props} />;
}

/** Trailing check of an option row; keeps its width when not selected. */
export function ComboboxItemCheck({
  selected,
  className,
}: {
  selected: boolean;
  className?: string;
}) {
  return (
    <Check
      data-selected={selected}
      className={cn(
        "ml-auto",
        selected ? "opacity-100" : "opacity-0",
        className,
      )}
    />
  );
}
