import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

// a failed TCP or ICMP check is stored with a latency of 0
const root = join(import.meta.dirname, "../endpoints");
const pipes = readdirSync(root).filter((file) =>
  /^endpoint__(tcp|icmp)_metrics_/.test(file),
);

test("finds the TCP and ICMP latency pipes", () => {
  expect(pipes).toHaveLength(41);
});

describe.each(pipes)("%s", (file) => {
  const sql = readFileSync(join(root, file), "utf8");

  test("leaves failed checks out of the latency", () => {
    if (!sql.includes("count()")) {
      expect(sql).toMatch(/^\s*AND error = 0$/m);
      return;
    }
    // Dropping the rows would drop them from the counts too. An output column
    // named `error` hides the table's own, so the table needs a name there.
    const ok = /\bAS error\b/i.test(sql) ? "checks.error = 0" : "error = 0";
    const measured = sql.match(/\(latency\b[^)]*\)/g) ?? [];
    expect(new Set(measured)).toEqual(new Set([`(latency, ${ok})`]));
    expect(sql).not.toMatch(/^\s*AND (checks\.)?error = 0$/m);
  });
});
