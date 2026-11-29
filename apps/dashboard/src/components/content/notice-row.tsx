import { cn } from "@openstatus/ui/lib/utils";

const TONE = {
  warning: "border-warning/40",
} as const;

/** An outlined line inside a card: what needs attention, and the button that fixes it. */
export function NoticeRow({
  tone,
  className,
  ...props
}: React.ComponentProps<"div"> & { tone: keyof typeof TONE }) {
  return (
    <div
      data-slot="notice-row"
      className={cn(
        "flex items-center justify-between gap-2 rounded-md border p-2 text-sm",
        TONE[tone],
        className,
      )}
      {...props}
    />
  );
}
