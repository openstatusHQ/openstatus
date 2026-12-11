"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Grid } from "@openstatus/ui/components/custom/grid";

import { CopyRow } from "@/components/common/copy-row";
import {
  ChangesTable,
  buildAuditLogChangeRows,
} from "@/components/common/table/changes-table";
import {
  RowDetails,
  RowDetailsList,
  RowDetailsSection,
  RowDetailsTitle,
} from "@/components/content/table/row-details";

type AuditLog = RouterOutputs["auditLog"]["list"]["items"][number];

export function DataTableRowDetails({ row }: { row: AuditLog }) {
  const changes = buildAuditLogChangeRows(row);

  return (
    <RowDetails>
      {changes.length ? (
        <Grid cols={{ base: "1", md: "3" }} gap="4">
          <RowDetailsSection wide>
            <RowDetailsTitle>Changes</RowDetailsTitle>
            <ChangesTable changes={changes} />
          </RowDetailsSection>
          <RowDetailsSection>
            <RowDetailsTitle>Entry</RowDetailsTitle>
            <RowDetailsList>
              <CopyRow label="Entity Type" value={row.entityType} />
              <CopyRow label="Entity ID" value={row.entityId} />
              <CopyRow label="Actor Type" value={row.actorType} />
              <CopyRow label="Actor ID" value={row.actorId} />
              {row.user?.name ? (
                <CopyRow label="User Name" value={row.user.name} />
              ) : null}
              {row.user?.email ? (
                <CopyRow label="User Email" value={row.user.email} />
              ) : null}
            </RowDetailsList>
          </RowDetailsSection>
        </Grid>
      ) : null}
    </RowDetails>
  );
}
