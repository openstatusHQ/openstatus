import { cn } from "@/lib/utils";

/** `label`: shows a dash and leaves the words to screen readers. */
export function TableCellEmpty({
  children = "None",
  label,
  className,
  ...props
}: React.ComponentProps<"div"> & { label?: string }) {
  return (
    <div className={cn("text-muted-foreground/50", className)} {...props}>
      {label ? (
        <>
          <span aria-hidden="true">—</span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        children
      )}
    </div>
  );
}
