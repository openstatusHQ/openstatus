import { Badge } from "@openstatus/ui/components/ui/badge";
import { cn } from "@openstatus/ui/lib/utils";

function actionColor(action: string) {
  if (action.endsWith(".create"))
    return "bg-success/10 text-success border-success/20";
  if (action.endsWith(".update")) return "bg-info/10 text-info border-info/20";
  if (action.endsWith(".delete"))
    return "bg-destructive/10 text-destructive border-destructive/20";
  return "bg-muted/10 text-muted-foreground border-muted/20";
}

/** An audit action (`monitor.create`) tinted by its verb. */
export function AuditActionBadge({
  action,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "variant" | "children"> & {
  action: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-xs", actionColor(action), className)}
      {...props}
    >
      {action}
    </Badge>
  );
}
