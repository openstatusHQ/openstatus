import { Popover } from "@openstatus/ui/components/ui/popover";
import { Separator } from "@openstatus/ui/components/ui/separator";

import {
  PopoverHintBody,
  PopoverHintContent,
  PopoverHintTitle,
  PopoverHintTrigger,
} from "@/components/common/overlay/popover-hint";

export function PopoverQuantile({
  children,
  ...props
}: Omit<React.ComponentProps<typeof PopoverHintTrigger>, "className">) {
  return (
    <Popover>
      <PopoverHintTrigger {...props}>{children}</PopoverHintTrigger>
      <PopoverHintContent>
        <PopoverHintTitle>
          A quantile represents a specific percentile in your dataset.
        </PopoverHintTitle>
        <Separator />
        <PopoverHintBody>
          For example, p50 is the 50th percentile - the point below which 50% of
          data falls. Higher percentiles include more data and highlight the
          upper range.
        </PopoverHintBody>
      </PopoverHintContent>
    </Popover>
  );
}
