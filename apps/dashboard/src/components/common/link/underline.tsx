import NextLink from "next/link";

import { cn } from "@/lib/utils";

/** An always-underlined link that keeps the colour of its sentence. */
export function LinkUnderline({
  className,
  ...props
}: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      className={cn("font-medium underline underline-offset-4", className)}
      {...props}
    />
  );
}
