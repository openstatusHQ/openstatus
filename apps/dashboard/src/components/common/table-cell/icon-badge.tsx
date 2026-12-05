import { Badge } from "@openstatus/ui/components/ui/badge";

/** A small mono badge led by an icon, e.g. a notification provider. */
export function TableCellIconBadge({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <Badge variant="secondary" className="px-1.5 font-mono text-[10px]">
      <Icon className="size-2.5" />
      {children}
    </Badge>
  );
}
