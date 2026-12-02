import { Popover } from "@openstatus/ui/components/ui/popover";
import { Separator } from "@openstatus/ui/components/ui/separator";

import {
  PopoverHintBody,
  PopoverHintContent,
  PopoverHintTitle,
  PopoverHintTrigger,
} from "@/components/common/overlay/popover-hint";

export function PopoverResolution({
  children,
  ...props
}: Omit<React.ComponentProps<typeof PopoverHintTrigger>, "className">) {
  return (
    <Popover>
      <PopoverHintTrigger {...props}>{children}</PopoverHintTrigger>
      <PopoverHintContent>
        <PopoverHintTitle>
          Run data aggregation on fixed time boundaries.
        </PopoverHintTitle>
        <Separator />
        <PopoverHintBody>
          A 30-minute resolution aligns to the top or bottom of the hour (e.g.,
          00:00, 00:30) so all intervals are consistent for analysis.
        </PopoverHintBody>
      </PopoverHintContent>
    </Popover>
  );
}
