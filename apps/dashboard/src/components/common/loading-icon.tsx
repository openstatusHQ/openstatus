import { Loading } from "@openstatus/icons";
import { cn } from "@openstatus/ui/lib/utils";

/** The spinning glyph inside a busy button; the button keeps its own label. */
export function LoadingIcon({
  className,
  ...props
}: React.ComponentProps<typeof Loading>) {
  return <Loading className={cn("animate-spin", className)} {...props} />;
}
