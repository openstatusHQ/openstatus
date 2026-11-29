import { monitorTypes } from "@/data/monitors.client";

/** A monitor's type with its glyph; the raw job type when it is not a known one. */
export function MonitorTypeLabel({ jobType }: { jobType: string }) {
  const type = monitorTypes.find((type) => type.id === jobType);
  if (!type) return <span className="uppercase">{jobType}</span>;
  return (
    <span className="flex items-center gap-1">
      <span>{type.label}</span>
      <type.icon className="text-muted-foreground h-2.5 w-2.5" />
    </span>
  );
}
