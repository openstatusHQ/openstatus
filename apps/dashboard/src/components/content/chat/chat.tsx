import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  InputGroupAddon,
  InputGroupTextarea,
} from "@openstatus/ui/components/ui/input-group";
import { cn } from "@openstatus/ui/lib/utils";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import { AppPageMain } from "@/components/content/layout/app-page";
import {
  Section,
  SectionGroup,
  SectionHeader,
} from "@/components/content/layout/section";

/**
 * `ChatBody`, then what stays put below it (`ChatBanner`, `ChatComposer`).
 * From md up only the body scrolls, so its scrollbar ends at the composer;
 * below, the document scrolls and the composer sticks to the bottom.
 */
export function ChatLayout({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-layout"
      data-app-panel-moves
      // takes the panel's offset for the body and the composer together
      className={cn(
        "min-h-app-below-header flex min-w-0 flex-1 flex-col md:min-h-0 xl:mr-(--app-panel-offset)",
        className,
      )}
      {...props}
    />
  );
}

export function ChatBody({
  className,
  ...props
}: React.ComponentProps<typeof AppPageMain>) {
  return (
    <AppPageMain
      className={cn("flex flex-col xl:mr-0", className)}
      {...props}
    />
  );
}

export function ChatEmpty({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-empty"
      className={cn(
        // no side padding: the intro's own px-4 sets the edge, as in the thread
        "flex flex-1 flex-col items-center justify-center gap-10 py-6",
        className,
      )}
      {...props}
    />
  );
}

export function ChatThread({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div data-slot="chat-thread" className={cn("flex-1", className)} {...props}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
        {children}
      </div>
    </div>
  );
}

export function ChatBanner({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-banner"
      className={cn(
        "bg-destructive/10 text-destructive border-t px-4 py-2 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function ChatCrash({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-crash"
      className={cn("mx-auto max-w-3xl px-4 py-6 text-sm", className)}
      {...props}
    >
      <div className="bg-destructive/10 text-destructive rounded-md border p-4">
        {children}
      </div>
    </div>
  );
}

export function ChatComposer({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-composer"
      className={cn(
        "bg-background sticky bottom-0 z-10 border-t pt-3 pb-2 md:static",
        // the same gutter as the body, so both center on one axis
        "md:[scrollbar-gutter:stable] md:overflow-hidden",
        className,
      )}
      {...props}
    >
      {/* px-4 inside the max width, like the thread and the intro: one edge */}
      <div className="mx-auto flex max-w-3xl flex-col gap-1 px-4">
        {children}
      </div>
    </div>
  );
}

export function ChatComposerTextarea({
  className,
  ...props
}: React.ComponentProps<typeof InputGroupTextarea>) {
  return (
    <InputGroupTextarea
      // the stock `min-h-16` is two rows; an empty prompt is one
      className={cn("min-h-0", className)}
      {...props}
    />
  );
}

export function ChatComposerActions({
  className,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupAddon>, "align">) {
  return (
    <InputGroupAddon
      align="block-end"
      className={cn("justify-end px-2 py-2", className)}
      {...props}
    />
  );
}

export function ChatHistoryPanel({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-history"
      className={cn("flex w-full max-w-xl flex-col gap-2 px-4", className)}
      {...props}
    />
  );
}

export function ChatHistoryLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-history-label"
      className={cn(
        "text-muted-foreground font-mono text-xs tracking-wide uppercase",
        className,
      )}
      {...props}
    />
  );
}

export function ChatHistoryLink({
  className,
  ...props
}: React.ComponentProps<typeof Link>) {
  return (
    <Link
      data-slot="chat-history-link"
      className={cn(
        "text-muted-foreground hover:text-foreground flex items-center justify-between gap-3 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function ChatHistoryMore({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="chat-history-more"
      className={cn(
        "text-muted-foreground hover:text-foreground self-start font-mono text-xs",
        className,
      )}
      {...props}
    />
  );
}

export function ChatIntro({
  className,
  ...props
}: React.ComponentProps<typeof SectionGroup>) {
  return (
    <SectionGroup className={cn("mx-auto max-w-3xl", className)} {...props} />
  );
}

export function ChatIntroSection({
  className,
  ...props
}: React.ComponentProps<typeof Section>) {
  return (
    <Section
      className={cn("flex w-full flex-col items-center", className)}
      {...props}
    />
  );
}

export function ChatIntroHeader({
  className,
  ...props
}: React.ComponentProps<typeof SectionHeader>) {
  return (
    <SectionHeader
      className={cn("max-w-2xl text-center", className)}
      {...props}
    />
  );
}

/** A quieter clause inside the intro description. */
export function ChatIntroAside({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-intro-aside"
      className={cn("text-muted-foreground/80", className)}
      {...props}
    />
  );
}

export function ChatIntroBadge({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "variant">) {
  return (
    <Badge
      variant="secondary"
      className={cn("bg-info/10 text-info", className)}
      {...props}
    />
  );
}

export function ChatIntroNote({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Note>, "size">) {
  return (
    <Note
      size="sm"
      className={cn("text-muted-foreground w-full max-w-2xl", className)}
      {...props}
    />
  );
}

export function ChatSuggestionButton({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("rounded-full px-4", className)}
      {...props}
    />
  );
}
