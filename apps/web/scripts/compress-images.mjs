import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const PUBLIC_DIR = path.resolve(fileURLToPath(import.meta.url), "../../public");
const ROOTS = ["assets", "docs"].map((dir) => path.join(PUBLIC_DIR, dir));
const EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);
const MAX_WIDTH = 2560;
const MIN_SAVING = 0.05;
const CHECK_THRESHOLD = 0.1;

const check = process.argv.includes("--check");
const all = process.argv.includes("--all");

// `--check` looks only at images changed against origin/main so it stays fast
// enough for `pnpm verify`; without that ref (shallow CI clone) it checks all.
function changedFiles() {
  try {
    const git = (...args) =>
      execFileSync("git", args, { cwd: PUBLIC_DIR, encoding: "utf8" });
    const top = git("rev-parse", "--show-toplevel").trim();
    const base = git("merge-base", "origin/main", "HEAD").trim();
    const names = [
      ...git("diff", "--name-only", base, "--", ".").split("\n"),
      ...git("ls-files", "--others", "--exclude-standard", ".").split("\n"),
    ];
    return new Set(
      names
        .filter(Boolean)
        .map((name) =>
          path.resolve(name.startsWith("apps/") ? top : PUBLIC_DIR, name),
        )
        .filter(existsSync),
    );
  } catch {
    return null;
  }
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) yield full;
  }
}

// Resize only when the rounded height keeps the same aspect ratio, so layouts
// sized from the intrinsic dimensions render identically.
function targetWidth({ width, height }) {
  if (width <= MAX_WIDTH) return null;
  const newHeight = Math.round((height * MAX_WIDTH) / width);
  const sameAspect =
    Math.abs(newHeight * width - height * MAX_WIDTH) / (height * MAX_WIDTH) <
    0.001;
  return sameAspect ? MAX_WIDTH : null;
}

async function compress(file) {
  const input = await readFile(file);
  const isPng = path.extname(file).toLowerCase() === ".png";
  const { autoOrient: displayed } = await sharp(input).metadata();
  const width = targetWidth(displayed);

  // Without keepIccProfile sharp converts to sRGB and strips the profile, which
  // shifts colours of the many Display P3 screenshots here.
  let pipeline = sharp(input).autoOrient().keepIccProfile();
  if (width) pipeline = pipeline.resize({ width });
  pipeline = isPng
    ? pipeline.png({
        compressionLevel: 9,
        effort: 10,
        adaptiveFiltering: true,
        palette: false,
      })
    : pipeline.jpeg({ mozjpeg: true, quality: 85 });

  const output = await pipeline.toBuffer();
  const saving = 1 - output.length / input.length;
  const resized = Boolean(width);
  // A lossless re-encode of a downscaled palette PNG can outgrow the original.
  const write = saving >= MIN_SAVING || (resized && saving > 0);
  const wide = displayed.width > MAX_WIDTH && !(resized && write);
  return { file, input, output, saving, resized, write, wide };
}

const files = [];
for (const root of ROOTS) {
  for await (const file of walk(root)) files.push(file);
}
const touched = check && !all ? changedFiles() : null;
const queue = touched ? files.filter((file) => touched.has(file)) : files;

const results = [];
await Promise.all(
  Array.from({ length: availableParallelism() }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      results.push(await compress(file));
    }
  }),
);
results.sort((a, b) => a.file.localeCompare(b.file));

const rel = (file) => path.relative(PUBLIC_DIR, file);
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

for (const r of check ? [] : results.filter((r) => r.wide)) {
  console.warn(
    `  ${rel(r.file)}: wider than ${MAX_WIDTH}px, left as is (resize would change aspect or grow the file)`,
  );
}

if (check) {
  const failures = results.filter(
    (r) => (r.resized && r.write) || r.saving > CHECK_THRESHOLD,
  );
  for (const r of failures) {
    const reason = r.resized
      ? `wider than ${MAX_WIDTH}px`
      : `${(r.saving * 100).toFixed(1)}% smaller after compression`;
    console.error(`  ${rel(r.file)}: ${reason}`);
  }
  if (failures.length > 0) {
    console.error(
      `\n${failures.length} image(s) need compression. Run: pnpm --filter @openstatus/web images:compress`,
    );
    process.exit(1);
  }
  console.log(`${results.length} images checked, all compressed.`);
  process.exit(0);
}

let before = 0;
let after = 0;
let changed = 0;
let resized = 0;
for (const r of results) {
  before += r.input.length;
  if (!r.write) {
    after += r.input.length;
    continue;
  }
  await writeFile(r.file, r.output);
  after += r.output.length;
  changed++;
  if (r.resized) resized++;
  console.log(
    `  ${rel(r.file)}: ${kb(r.input.length)} -> ${kb(r.output.length)}${r.resized ? " (resized)" : ""}`,
  );
}

console.log(
  `\n${changed}/${results.length} images changed (${resized} resized): ${kb(before)} -> ${kb(after)}`,
);
