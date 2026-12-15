import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { TableCellText } from "@/components/common/table-cell/text";
import type { EntityKind } from "@/data/entity-refs.client";

const resourceKinds = {
  status_report: "statusReport",
  maintenance: "maintenance",
  incident: "incident",
  monitor: "monitor",
  status_page: "page",
  page_component: "pageComponent",
  notification: "notification",
  private_location: "privateLocation",
} as const satisfies Record<string, EntityKind>;

/** An event's `data`: each resource id as an entity ref, an unknown key as text. */
export function EventData({ data }: { data: Record<string, string> }) {
  const entries = Object.entries(data);
  if (entries.length === 0) return <TableCellText value={null} empty="None" />;
  return (
    <>
      {entries.map(([resource, id]) => {
        const kind = resourceKinds[resource as keyof typeof resourceKinds];
        return kind ? (
          <EntityRef key={resource} kind={kind} id={Number(id)} />
        ) : (
          <TableCellText key={resource} value={`${resource} ${id}`} mono />
        );
      })}
    </>
  );
}
