import { Loading } from "@openstatus/icons";
import { FormLabel } from "@openstatus/ui/components/ui/form";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { Textarea } from "@openstatus/ui/components/ui/textarea";

import { cn } from "../../../lib/utils";

export function FeedbackBar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="feedback-bar"
      className={cn(
        "bg-border text-muted-foreground [&>*]:bg-background [&>*]:hover:bg-muted flex items-stretch gap-px border bg-clip-padding font-mono [&>*]:flex [&>*]:items-center [&>*]:justify-center [&>*]:py-2 [&>*]:transition-colors [&>*]:disabled:pointer-events-none",
        className,
      )}
      {...props}
    />
  );
}

const TONE = {
  success: "hover:text-success data-[active=true]:text-success",
  destructive: "hover:text-destructive data-[active=true]:text-destructive",
  foreground: "hover:text-foreground data-[active=true]:text-foreground",
} as const;

export function FeedbackBarButton({
  className,
  tone,
  active,
  wide,
  ...props
}: React.ComponentProps<"button"> & {
  tone: keyof typeof TONE;
  active?: boolean;
  /** Take the rest of the bar instead of an icon-sized cell. */
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="feedback-bar-button"
      data-active={active}
      className={cn(
        "data-[active=true]:bg-muted",
        TONE[tone],
        wide ? "flex-1" : "w-10",
        className,
      )}
      {...props}
    />
  );
}

export function FeedbackPopoverContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      align="end"
      side="bottom"
      className={cn("w-64 rounded-none p-0", className)}
      {...props}
    />
  );
}

export function FeedbackThanks({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="feedback-thanks"
      className={cn(
        "flex flex-col items-center justify-center gap-1 p-3",
        className,
      )}
      {...props}
    />
  );
}

export function FeedbackForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  return (
    <form
      data-slot="feedback-form"
      className={cn("relative", className)}
      {...props}
    />
  );
}

export function FeedbackLabel({
  className,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return <FormLabel className={cn("sr-only", className)} {...props} />;
}

export function FeedbackTextarea({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      className={cn(
        "field-sizing-fixed h-[110px] resize-none rounded-none px-3 py-2",
        className,
      )}
      {...props}
    />
  );
}

export function FeedbackSubmit({
  className,
  loading,
  children,
  ...props
}: React.ComponentProps<"button"> & { loading?: boolean }) {
  return (
    <button
      type="submit"
      data-slot="feedback-submit"
      className={cn(
        "text-muted-foreground hover:text-foreground absolute right-2 bottom-2 flex items-center font-mono text-sm disabled:opacity-50",
        className,
      )}
      disabled={loading}
      {...props}
    >
      {loading ? <Loading className="size-4 animate-spin" /> : children}
    </button>
  );
}

export function FeedbackKbd({
  className,
  ...props
}: React.ComponentProps<typeof Kbd>) {
  return <Kbd className={cn("ml-1 font-mono", className)} {...props} />;
}
