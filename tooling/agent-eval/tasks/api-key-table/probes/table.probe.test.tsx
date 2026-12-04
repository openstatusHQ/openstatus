// @vitest-environment jsdom
// Hidden probe. Dropped next to the API keys table columns after the agent
// finished. Renders the columns in a browser-like DOM, effects included, so a
// cell that waits for hydration is graded on what the user ends up seeing.
// Each test is one rubric line; the first word of its title is the key.
import "@/test-preload";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, test } from "vitest";

import { columns } from "./columns";

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);

const key = (id: number, lastUsedAt: Date | null, expiresAt: Date | null) => ({
  id,
  name: `key ${id}`,
  description: "probe",
  prefix: "os_abcdef",
  scopes: ["read"],
  workspaceId: 1,
  createdById: 1,
  createdAt: at(-90),
  updatedAt: at(-90),
  lastUsedAt,
  expiresAt,
});

const KEYS = {
  usedAndExpired: key(1, at(-2), at(-1)),
  neverUsedAndExpired: key(2, null, at(-1)),
  neverUsedAndValid: key(3, null, at(30)),
  neverUsedNoExpiry: key(4, null, null),
};

// oxlint-disable-next-line typescript/no-explicit-any -- probe: the row type is the agent's to change
type AnyColumn = ColumnDef<any>;

function Table({ rows }: { rows: unknown[] }) {
  const table = useReactTable({
    data: rows,
    // The actions cell needs the app's providers and is not under test.
    columns: (columns as AnyColumn[]).filter((c) => c.id !== "actions"),
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <table>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getVisibleCells().map((cell) => (
              <td key={cell.id} data-column={cell.column.id}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What each cell says: its text, and any label a screen reader would read. */
const cells = new Map<keyof typeof KEYS, Map<string, string>>();

beforeAll(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const names = Object.keys(KEYS) as (keyof typeof KEYS)[];
  await act(async () => {
    createRoot(host).render(<Table rows={names.map((name) => KEYS[name])} />);
  });
  host.querySelectorAll("tr").forEach((tr, index) => {
    const row = new Map<string, string>();
    for (const td of tr.querySelectorAll("td")) {
      const labels = [...td.querySelectorAll("[aria-label], [title]")].map(
        (el) =>
          `${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""}`,
      );
      row.set(
        td.dataset.column ?? "",
        [td.textContent, ...labels].join(" ").replaceAll(/\s+/g, " ").trim(),
      );
    }
    cells.set(names[index], row);
  });
});

const rowText = (name: keyof typeof KEYS) =>
  [...(cells.get(name)?.values() ?? [])].join(" | ");

/** The last-used column, by its id: an accessor on `lastUsedAt` or an id like `last-used`. */
function lastUsedColumns() {
  const columns = [...(cells.get("usedAndExpired")?.keys() ?? [])];
  return columns.filter((column) => /last.?used/i.test(column));
}

test("lastUsed shows when a key was last used, in its own column", () => {
  const columns = lastUsedColumns();
  expect(columns).toHaveLength(1);
  expect(cells.get("usedAndExpired")?.get(columns[0])).toMatch(/\d/);
});

test("neverUsed renders a deliberate empty value in that column", () => {
  const columns = lastUsedColumns();
  expect(columns).toHaveLength(1);
  const text = cells.get("neverUsedAndExpired")?.get(columns[0]) ?? "";
  expect(text).not.toBe("");
  expect(text).not.toMatch(/\d|invalid|nan|null|undefined/i);
});

// Row-level on purpose: a badge beside the name is as good as one beside the
// date (references/good-badge-on-name.patch). The valid keys must stay silent.
test("expired is said in words on an expired key only", () => {
  expect(rowText("usedAndExpired")).toMatch(/expired/i);
  expect(rowText("neverUsedAndExpired")).toMatch(/expired/i);
  // Guard against a vacuous pass: the rows rendered at all.
  expect(rowText("neverUsedAndValid")).toContain("key 3");
  expect(rowText("neverUsedAndValid")).not.toMatch(/expired/i);
  expect(rowText("neverUsedNoExpiry")).not.toMatch(/expired/i);
});
