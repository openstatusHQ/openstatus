import { cn } from "../../lib/utils";

export function Kbd({
  className,
  push,
  ...props
}: React.ComponentProps<"kbd"> & {
  /** Push to the far end of a row. */
  push?: boolean;
}) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "bg-muted text-muted-foreground pointer-events-none inline-flex h-5 items-center gap-1 border px-1.5 font-mono text-[10px] font-medium opacity-100 select-none",
        push && "ml-auto",
        className,
      )}
      {...props}
    />
  );
}
