import {
  type RowSelectionState,
  createTable,
  getCoreRowModel,
} from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import { recordRowId, repeatRows } from "./row-id";

type Monitor = { id: number; name: string };

function selectedNames(data: Monitor[], rowSelection: RowSelectionState) {
  const table = createTable<Monitor>({
    data,
    columns: [{ accessorKey: "name" }],
    getCoreRowModel: getCoreRowModel(),
    getRowId: recordRowId,
    state: { rowSelection },
    onStateChange: () => {},
    renderFallbackValue: null,
  });
  return table.getSelectedRowModel().rows.map((row) => row.original.name);
}

describe("recordRowId", () => {
  it("uses the record's id, as a string", () => {
    expect(recordRowId({ id: 7 }, 0)).toBe("7");
    expect(recordRowId({ id: "a" }, 0)).toBe("a");
  });

  it("falls back to the index for a row without an id", () => {
    expect(recordRowId({ name: "API" }, 3)).toBe("3");
    expect(recordRowId({ id: null }, 2)).toBe("2");
  });

  it("keeps a selection on its row when the rows are reordered", () => {
    const search = { id: 3, name: "Search" };
    const website = { id: 4, name: "Website" };
    const selection = { [recordRowId(search, 0)]: true };

    expect(selectedNames([search, website], selection)).toEqual(["Search"]);
    expect(selectedNames([website, search], selection)).toEqual(["Search"]);
  });
});

describe("repeatRows", () => {
  it("repeats the rows with an id of their own each", () => {
    const rows = repeatRows(
      [
        { id: 2, name: "a" },
        { id: 5, name: "b" },
      ],
      3,
    );

    expect(rows.map((row) => row.name)).toEqual(["a", "b", "a", "b", "a", "b"]);
    expect(rows.map((row) => row.id)).toEqual([2, 5, 7, 10, 12, 15]);
  });

  it("returns nothing for no rows", () => {
    expect(repeatRows([], 3)).toEqual([]);
  });
});
