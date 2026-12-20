"use client";

import { Grid } from "@openstatus/ui/components/custom/grid";

import { TableCellBadge } from "@/components/common/table-cell/badge";
import { TableCellBoolean } from "@/components/common/table-cell/boolean";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";

export function TableCellFixture() {
  return (
    <Grid cols={{ base: "2", md: "4" }} gap="4">
      <TableCellText value="api.openstatus.dev" />
      <TableCellText value="api.openstatus.dev" mono />
      <TableCellText value="A long value that is cut with an ellipsis" clamp />
      <TableCellText value={null} />
      <TableCellNumber value={128} unit="ms" />
      <TableCellNumber value={99.98} unit="%" variant="success" />
      <TableCellNumber value={1240} unit="ms" variant="destructive" />
      <TableCellNumber value={null} />
      <TableCellBoolean value={true} />
      <TableCellBoolean value={false} />
      <TableCellBadge value="GET" />
      <TableCellEmpty />
      <TableCellEmpty label="No tags" />
    </Grid>
  );
}
