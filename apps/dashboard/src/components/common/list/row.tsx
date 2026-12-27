import { Check } from "@openstatus/icons";
import { cn } from "@openstatus/ui/lib/utils";

/** The check of a row you pick from a list; keeps its slot while unchecked. */
export function RowCheck({
  checked,
  className,
}: {
  checked: boolean;
  className?: string;
}) {
  return (
    <Check
      aria-hidden
      data-slot="row-check"
      data-checked={checked}
      className={cn(
        "size-4 shrink-0 opacity-0 data-[checked=true]:opacity-100",
        className,
      )}
    />
  );
}

/** What a row carries beside its text (a slug, "Public"), on its right edge. */
export function RowMeta({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="row-meta"
      className={cn(
        "text-muted-foreground ml-auto min-w-0 truncate pl-2 text-xs",
        className,
      )}
      {...props}
    />
  );
}

/** A count beside a label: muted, mono, tabular. */
export function Count({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="count"
      className={cn(
        "text-muted-foreground font-mono text-xs tabular-nums",
        className,
      )}
      {...props}
    />
  );
}
