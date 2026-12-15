import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";

import { summarizeEventTypes } from "@/data/webhooks.client";

/**
 * Webhook event types as mono badges, summarized first ("All events",
 * `resource.*`); past `max`, the rest sit behind a "+n" with a tooltip.
 */
export function EventTypeBadges({
  types,
  max = 2,
}: {
  types: readonly string[];
  max?: number;
}) {
  const items = summarizeEventTypes(types);
  const shown = max === Number.POSITIVE_INFINITY ? items : items.slice(0, max);
  const rest = items.slice(shown.length);

  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((item) => (
        <Badge key={item.label} variant="outline" className="font-mono">
          {item.label}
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
                {rest.map((item) => (
                  <span key={item.label}>{item.label}</span>
                ))}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : null}
    </div>
  );
}
