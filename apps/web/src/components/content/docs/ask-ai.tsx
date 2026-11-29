import { cn } from "../../../lib/utils";

type Glyph = React.ComponentType<{ className?: string }>;

export function AskAiCopyButton({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="ask-ai-copy-button"
      className={cn(
        "bg-background text-muted-foreground hover:bg-muted hover:text-foreground flex w-full gap-2 border px-1 py-2 font-mono whitespace-nowrap transition-colors",
        className,
      )}
      {...props}
    />
  );
}

/** Overlapping agent logos. Decorative: the button text carries the meaning. */
export function AskAiAvatars({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="ask-ai-avatars"
      aria-hidden="true"
      className={cn("flex items-center", className)}
      {...props}
    />
  );
}

export function AskAiAvatar({
  className,
  icon: Icon,
  ...props
}: React.ComponentProps<"span"> & { icon: Glyph }) {
  return (
    <span
      data-slot="ask-ai-avatar"
      className={cn(
        "bg-background -ml-1.5 flex size-5 items-center justify-center border first:ml-0",
        className,
      )}
      {...props}
    >
      <Icon className="size-3" />
    </span>
  );
}

const CELL =
  "flex items-center justify-center px-3 py-2 text-muted-foreground transition-[background-color,color,scale] duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-[0.97] motion-reduce:transition-colors motion-reduce:active:scale-100";

export function AskAiBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="ask-ai-bar"
      className={cn(
        "not-prose mb-6 flex w-fit max-w-full border text-base",
        className,
      )}
      {...props}
    />
  );
}

export function AskAiBarLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="ask-ai-bar-label"
      className={cn("text-muted-foreground px-3 py-2 max-sm:hidden", className)}
      {...props}
    />
  );
}

export function AskAiBarLink({
  className,
  icon: Icon,
  first,
  ...props
}: React.ComponentProps<"a"> & {
  icon: Glyph;
  /** The label before it hides on small screens, so the first link opens the bar. */
  first?: boolean;
}) {
  return (
    <a
      data-slot="ask-ai-bar-link"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        CELL,
        "w-10 border-l px-0",
        first && "max-sm:border-l-0",
        className,
      )}
      {...props}
    >
      <Icon className="size-3.5" />
    </a>
  );
}

export function AskAiBarButton({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="ask-ai-bar-button"
      className={cn(CELL, "border-l", className)}
      {...props}
    />
  );
}
