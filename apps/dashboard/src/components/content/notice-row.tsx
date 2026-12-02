import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

const noticeRowVariants = cva(
  "flex items-center justify-between gap-2 rounded-md border p-2 text-sm",
  { variants: { tone: { warning: "border-warning/40" } } },
);

/** An outlined line inside a card: what needs attention, and the button that fixes it. */
export function NoticeRow({
  tone,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  tone: NonNullable<VariantProps<typeof noticeRowVariants>["tone"]>;
}) {
  return (
    <div
      data-slot="notice-row"
      className={cn(noticeRowVariants({ tone }), className)}
      {...props}
    />
  );
}
