#!/usr/bin/env node
// Compare two folders of screenshots pixel by pixel. Exits 1 when a shot
// changed or went missing; a new shot is listed and passes.
//
//   node scripts/screenshot-diff.mjs <before> <after> [--out dir] [--tolerance 2]
//
// Writes `<name>.diff.png` (the after shot, changed pixels in magenta) and
// `report.md` into --out, default `<after>/../diff`.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// sharp is a dependency of apps/web, not of the root.
const sharp = createRequire(join(repo, "apps/web/package.json"))("sharp");

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args.splice(i, 2)[1];
};
const out = flag("out");
const tolerance = Number(flag("tolerance", "2"));
const NOISE_SHARE = 0.0002;
const NOISE_DELTA = 16;
const [before, after] = args.map((dir) => resolve(dir));
if (!before || !after || !existsSync(after)) {
  console.error("usage: screenshot-diff.mjs <before> <after> [--out dir]");
  process.exit(2);
}
const outDir = resolve(out ?? join(after, "..", "diff"));
mkdirSync(outDir, { recursive: true });

const shots = (dir) =>
  existsSync(dir)
    ? readdirSync(dir).filter(
        (f) => f.endsWith(".png") && !f.endsWith(".diff.png"),
      )
    : [];
const raw = (file) =>
  sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

const rows = [];
for (const name of [...new Set([...shots(before), ...shots(after)])].sort()) {
  const a = join(before, name);
  const b = join(after, name);
  if (!existsSync(a)) {
    rows.push({ name, state: "new" });
    continue;
  }
  if (!existsSync(b)) {
    rows.push({ name, state: "removed" });
    continue;
  }
  const [x, y] = await Promise.all([raw(a), raw(b)]);
  if (x.info.width !== y.info.width || x.info.height !== y.info.height) {
    rows.push({
      name,
      state: "changed",
      detail: `${x.info.width}×${x.info.height} → ${y.info.width}×${y.info.height}`,
    });
    continue;
  }
  let changed = 0;
  let largest = 0;
  const marked = Buffer.from(y.data);
  for (let i = 0; i < x.data.length; i += 4) {
    const delta = Math.max(
      Math.abs(x.data[i] - y.data[i]),
      Math.abs(x.data[i + 1] - y.data[i + 1]),
      Math.abs(x.data[i + 2] - y.data[i + 2]),
      Math.abs(x.data[i + 3] - y.data[i + 3]),
    );
    if (delta <= tolerance) continue;
    changed++;
    largest = Math.max(largest, delta);
    marked.set([255, 0, 255, 255], i);
  }
  // Two shots of the same page differ by a few faint pixels on rounded
  // corners. A real change is either stronger or wider than that.
  if (changed / (x.data.length / 4) <= NOISE_SHARE && largest <= NOISE_DELTA)
    changed = 0;
  if (changed === 0) {
    rows.push({ name, state: "same" });
    continue;
  }
  const { width, height } = y.info;
  await sharp(marked, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(join(outDir, name.replace(/\.png$/, ".diff.png")));
  rows.push({
    name,
    state: "changed",
    detail: `${changed} px (${((changed / (width * height)) * 100).toFixed(2)}%)`,
  });
}

const count = (state) => rows.filter((r) => r.state === state).length;
const summary = `${count("changed")} changed, ${count("removed")} removed, ${count("new")} new, ${count("same")} identical`;
const listed = rows.filter((r) => r.state !== "same");
const report = [
  `Kit screenshots: ${summary}.`,
  "",
  ...(listed.length > 0
    ? [
        "| Shot | State | Difference |",
        "|---|---|---|",
        ...listed.map((r) => `| ${r.name} | ${r.state} | ${r.detail ?? ""} |`),
      ]
    : []),
  "",
].join("\n");
writeFileSync(join(outDir, "report.md"), report);
console.log(report);
console.log(`diff images and report.md: ${outDir}`);
process.exit(count("changed") + count("removed") > 0 ? 1 : 0);
