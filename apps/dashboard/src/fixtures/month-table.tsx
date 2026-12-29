"use client";

import { TableBody, TableHeader } from "@openstatus/ui/components/ui/table";

import {
  MonthTable,
  MonthTableCell,
  MonthTableHead,
  MonthTableHint,
  MonthTableMonth,
  MonthTableRow,
} from "@/components/content/history/month-table";
import { thresholdTone } from "@/data/history-highlight.client";

const THRESHOLD = 99.9;

const MONTHS = ["Dec", "Nov", "Oct", "Sep", "Aug", "Jul"];
const ROWS = [
  { name: "API", values: [99.97, 99.7, 100, 100, 100, null], total: 99.934 },
  {
    name: "A component with a long name that is cut with an ellipsis",
    values: [99.98, 99.91, 99.93, 100, 100, null],
    total: 99.964,
  },
];

const pct = (value: number | null) =>
  value === null ? "—" : `${value.toFixed(3)}%`;

export function MonthTableFixture() {
  return (
    <MonthTable
      footer={
        <MonthTableHint>
          Pick a month for its days. A component's month reads green at 99.9% or
          above, red below.
        </MonthTableHint>
      }
    >
      <TableHeader>
        <MonthTableRow>
          <MonthTableHead name>Component</MonthTableHead>
          {MONTHS.map((month) => (
            <MonthTableHead key={month} selected={month === "Nov"}>
              <MonthTableMonth aria-pressed={month === "Nov"}>
                {month}
              </MonthTableMonth>
            </MonthTableHead>
          ))}
          <MonthTableHead>Total</MonthTableHead>
        </MonthTableRow>
      </TableHeader>
      <TableBody>
        <MonthTableRow>
          <MonthTableCell name>Combined</MonthTableCell>
          <MonthTableCell>99.950%</MonthTableCell>
          <MonthTableCell tone="destructive" selected>
            99.610%
          </MonthTableCell>
          <MonthTableCell>99.930%</MonthTableCell>
          <MonthTableCell>100.000%</MonthTableCell>
          <MonthTableCell>100.000%</MonthTableCell>
          <MonthTableCell tone="faint">—</MonthTableCell>
          <MonthTableCell tone="destructive">99.872%</MonthTableCell>
        </MonthTableRow>
        {ROWS.map((row) => (
          <MonthTableRow key={row.name}>
            <MonthTableCell name title={row.name}>
              {row.name}
            </MonthTableCell>
            {row.values.map((value, i) => (
              <MonthTableCell
                key={MONTHS[i]}
                selected={MONTHS[i] === "Nov"}
                tone={thresholdTone(value, THRESHOLD)}
              >
                {pct(value)}
              </MonthTableCell>
            ))}
            <MonthTableCell tone={thresholdTone(row.total, THRESHOLD)}>
              {pct(row.total)}
            </MonthTableCell>
          </MonthTableRow>
        ))}
      </TableBody>
    </MonthTable>
  );
}
