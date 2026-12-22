import { TooltipContent } from "@openstatus/ui/components/ui/tooltip";

/**
 * Tooltip content for a list of unbounded length: one name per line, each
 * clipped to the tooltip's width. Past `max` the rest fold into "+N more".
 */
export function TooltipList({
  items,
  max = 10,
}: {
  items: { id: number | string; name: string }[];
  max?: number;
}) {
  const shown = items.slice(0, max);
  const restCount = items.length - shown.length;

  return (
    <TooltipContent>
      <div className="flex max-w-xs flex-col gap-0.5">
        {shown.map((item) => (
          <span key={item.id} className="truncate">
            {item.name}
          </span>
        ))}
        {restCount > 0 ? <span>+{restCount} more</span> : null}
      </div>
    </TooltipContent>
  );
}
