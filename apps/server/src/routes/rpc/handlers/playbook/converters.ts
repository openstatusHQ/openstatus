import type { PlaybookVariables } from "@openstatus/db/src/schema/playbooks/variables";
import type { Playbook, PlaybookSummary } from "@openstatus/proto/playbook/v1";

type DBPlaybook = {
  id: number;
  slug: string;
  title: string;
  description: string;
  content: string;
  variables: PlaybookVariables | null;
  createdAt: Date;
  updatedAt: Date;
};

export function playbookSummaryToProto(row: DBPlaybook): PlaybookSummary {
  return {
    $typeName: "openstatus.playbook.v1.PlaybookSummary" as const,
    id: String(row.id),
    slug: row.slug,
    title: row.title,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function playbookToProto(row: DBPlaybook): Playbook {
  return {
    $typeName: "openstatus.playbook.v1.Playbook" as const,
    id: String(row.id),
    slug: row.slug,
    title: row.title,
    description: row.description,
    content: row.content,
    variables: row.variables ?? {},
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
