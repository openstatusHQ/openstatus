import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";

/**
 * The mark of a tag: a small rounded square in the tag's own colour, which is
 * user data and so not a token. Square, because a round dot is a status.
 */
export function TagMark({
  color,
  className,
}: {
  color: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-slot="tag-mark"
      className={cn(
        "size-2 shrink-0 rounded-xs ring-1 ring-(--tag-mark-ring)",
        className,
      )}
      style={{ backgroundColor: color }}
    />
  );
}

/** A tag wherever one is shown: its mark and its name. No border, no pill. */
export function Tag({
  color,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> & { color: string }) {
  return (
    <span
      data-slot="tag"
      className={cn("inline-flex min-w-0 items-center gap-1.5", className)}
      {...props}
    >
      <TagMark color={color} />
      <span className="truncate">{children}</span>
    </span>
  );
}

type TagValue = { id?: number | string; name: string; color: string };

/**
 * Tags side by side. Past `max` the rest fold into "+N", and hovering or
 * focusing it lists them. Inside a button, `overflow="count"` keeps "+N" plain
 * text: a tooltip trigger there would be a button in a button.
 */
export function TagList({
  tags,
  max = 3,
  overflow = "tooltip",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  tags: TagValue[];
  max?: number;
  overflow?: "tooltip" | "count";
}) {
  const shown = tags.slice(0, max);
  const rest = tags.slice(max);
  return (
    <span
      data-slot="tag-list"
      className={cn("flex min-w-0 items-center gap-x-3 gap-y-1", className)}
      {...props}
    >
      {shown.map((tag) => (
        <Tag key={tag.id ?? tag.name} color={tag.color}>
          {tag.name}
        </Tag>
      ))}
      {rest.length > 0 && overflow === "count" ? (
        <span className="text-muted-foreground shrink-0 font-mono text-xs">
          +{rest.length}
        </span>
      ) : null}
      {rest.length > 0 && overflow === "tooltip" ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger className="text-muted-foreground focus-visible:ring-ring/50 shrink-0 rounded-sm font-mono text-xs outline-none focus-visible:ring-3">
              +{rest.length}
            </TooltipTrigger>
            <TooltipContent>
              <span className="flex flex-col gap-1">
                {rest.map((tag) => (
                  <Tag key={tag.id ?? tag.name} color={tag.color}>
                    {tag.name}
                  </Tag>
                ))}
              </span>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : null}
    </span>
  );
}
