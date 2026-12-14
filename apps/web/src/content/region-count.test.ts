import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { AVAILABLE_REGIONS } from "@openstatus/regions";
import { expect, test } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const pages = join(here, "pages");

// Dated posts keep the count that was true when they were written.
const DATED = ["blog", "changelog"];

function mdxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return DATED.includes(entry.name) ? [] : mdxFiles(path);
    }
    return entry.name.endsWith(".mdx") ? [path] : [];
  });
}

// "27 regions", "27 global regions", "27-region", "27 locations".
const COUNT =
  /\b(\d{2})\+?[ -](?:(?:global|monitoring) )?(?:regions?|locations)\b/gi;

test("every stated region count matches the regions that are live", () => {
  const live = AVAILABLE_REGIONS.length;
  const files = [...mdxFiles(pages), join(here, "llms-context.ts")];
  const wrong = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(COUNT)]
      // Smaller numbers are a monitor's own selection ("4 of 6 regions").
      .filter((m) => Number(m[1]) >= 20 && Number(m[1]) !== live)
      .map((m) => `${relative(here, file)}: "${m[0]}" (live: ${live})`),
  );
  expect(wrong).toEqual([]);
});
