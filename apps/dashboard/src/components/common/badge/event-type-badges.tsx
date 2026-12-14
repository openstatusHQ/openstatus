import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";

/** Webhook event types as mono badges; past `max`, the rest sit behind a "+n" with a tooltip. */
export function EventTypeBadges({
  types,
  max = 2,
}: {
  types: readonly string[];
  max?: number;
}) {
  const shown = max === Number.POSITIVE_INFINITY ? types : types.slice(0, max);
  const rest = types.slice(shown.length);

  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((type) => (
        <Badge key={type} variant="outline" className="font-mono">
          {type}
        </Badge>
      ))}
      {rest.length ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* focusable so keyboard users can open the tooltip */}
              <Badge variant="secondary" className="font-mono" tabIndex={0}>
                +{rest.length}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              <div className="flex flex-col gap-0.5 font-mono">
                {rest.map((type) => (
                  <span key={type}>{type}</span>
                ))}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : null}
    </div>
  );
}
