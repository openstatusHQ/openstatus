/**
 * Rules the codebase does not meet everywhere yet. This counts the violations
 * per file and compares against `baseline.json`: a file may not exceed its
 * count, a file that is not listed has a count of zero, and a file that
 * improved must have its count lowered (`--update` does that, and never
 * raises one). `--seed <metric>` records today's counts for a metric that has
 * no baseline yet, which is how a new metric starts.
 *
 * Three sources: a text scan for escape hatches, which need a written reason,
 * the oxlint rules enabled in `oxlint.json`, which are too widely broken to
 * turn on in `oxlint.config.ts`, and the kit parts no fixture renders. Runs on
 * node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../..");
const BASELINE = join(HERE, "baseline.json");
const LINT_CONFIG = join(HERE, "oxlint.json");
const LINT_PATHS = ["apps", "packages"];

const CODE = /\.(?:tsx?|mts|mjs)$/;
const CONTENT = /^apps\/web\/src\/content\/pages\/.*\.mdx$/;
const IS_TEST = /\.test\.tsx?$|\/__tests__\/|\/test\//;
const KIT =
  /^apps\/(?:dashboard|status-page|web)\/src\/components\/(?:common|content)\/.*\.tsx$/;
// Everything that renders: the apps and the shared UI package. Stock shadcn
// primitives are not ours to restyle, so the design rules skip them.
const UI = /^(?:apps\/[\w-]+\/src|packages\/ui\/src)\/.*\.tsx$/;
const STOCK_UI = /^packages\/ui\/src\/components\/ui\//;
const BLOCKS = /^packages\/ui\/src\/components\/blocks\/.*\.tsx$/;
const WEB = /^apps\/web\/src\/.*\.tsx$/;
const WEB_DEMO = /^apps\/web\/src\/content\/mdx-components\/demo\//;
const PALETTE =
  /(?<![\w-])(?:text|bg|border|ring|outline|fill|stroke|decoration|shadow|from|via|to)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}(?![\w-])/;
// Apps with a `/kit` route that renders `src/fixtures`.
const FIXTURE_APPS = ["dashboard"];
// `w-[137px]`, not a variant like `data-[state=open]:` or `group-data-[x]/name:`.
const ARBITRARY_VALUE = /[a-z0-9]-\[[^\]\s]+\](?!:|\/[\w-]+:)/;
const IGNORED = [
  /^packages\/proto\/gen\//,
  /_pb\.ts$/,
  /\.d\.ts$/,
  /^tooling\/oxlint\/fixtures\//,
  /^tooling\/ratchet\//,
  // Vendored from the data-table-filters shadcn registry.
  /^packages\/ui\/src\/(components|lib)\/data-table-filters\//,
];

type Metric = {
  fix: string;
  /** Files the text scan covers; code by default. */
  files?: RegExp;
  skip?: (file: string) => boolean;
  /** Whether line `i` is a violation. Absent for an oxlint rule. */
  test?: (lines: string[], i: number) => boolean;
};

const CAST = /\bas (?:never|any|unknown as)\b/;
const COMMENT_ONLY = /^\s*(?:\/\/|\*|\/\*)/;

const COMPETITOR_LINK = new RegExp(
  `https?://(?:[\\w-]+\\.)*(?:${[
    "betterstack.com",
    "betteruptime.com",
    "uptimerobot.com",
    "statuspage.io",
    "instatus.com",
    "pingdom.com",
    "checklyhq.com",
    "incident.io",
    "status.io",
    "hyperping.com",
    "statuscake.com",
    "datadoghq.com",
  ]
    .map((d) => d.replaceAll(".", "\\."))
    .join("|")})\\b`,
);

// Rendered to an image, where no stylesheet and so no token reaches.
const IMAGE_ROUTE =
  /\/app\/(?:.*\/)?(?:route|opengraph-image)\.tsx$|\/app\/api\/og\//;
const design = (file: string) =>
  IS_TEST.test(file) || STOCK_UI.test(file) || IMAGE_ROUTE.test(file);
/** `pattern` inside a string on a line of code, where class names live. */
function className(line: string, pattern: RegExp) {
  if (COMMENT_ONLY.test(line)) return false;
  return (line.match(/"[^"]*"|'[^']*'|`[^`]*`?|[^"'`]+$/g) ?? []).some(
    (part) => /^["'`]/.test(part) && pattern.test(part),
  );
}

const DASHBOARD_TABLE =
  /^apps\/dashboard\/src\/components\/data-table\/.*\.tsx$/;
const DASHBOARD_PAGE = /^apps\/dashboard\/src\/(?:app|components)\/.*\.tsx$/;
const ANCHORED = /<(?:FormCard|Section)(?![\w.])/;
/** The opening tag that starts on line `i`, up to its closing `>`. */
function openingTag(lines: string[], i: number) {
  const text = lines.slice(i, i + 30).join("\n");
  let depth = 0;
  for (let c = text.search(ANCHORED); c < text.length; c++) {
    if (text[c] === "{") depth++;
    else if (text[c] === "}") depth--;
    else if (text[c] === ">" && depth === 0) return text.slice(0, c + 1);
  }
  return text;
}

const METRICS: Record<string, Metric> = {
  "lint-disable-without-reason": {
    fix: "End the directive with ` -- <why the rule does not apply here>`.",
    test: (lines, i) =>
      /(?:oxlint|eslint)-disable/.test(lines[i]) && !/ -- \S/.test(lines[i]),
  },
  "ts-expect-error-without-reason": {
    fix: "Say why after the directive: `// @ts-expect-error <reason>`.",
    test: (lines, i) => /@ts-expect-error\s*(?:\*\/\}?)?\s*$/.test(lines[i]),
  },
  "ts-ignore": {
    fix: "Use `// @ts-expect-error <reason>`, which fails once the error is gone.",
    test: (lines, i) => /@ts-ignore/.test(lines[i]),
  },
  "biome-ignore": {
    fix: "Biome is gone and the comment does nothing. Delete it, or use an oxlint directive with a reason.",
    test: (lines, i) => /biome-ignore/.test(lines[i]),
  },
  "cast-without-reason": {
    fix: "Put the cast in a named helper with a `// safe because …` comment in the six lines above it.",
    skip: (file) => IS_TEST.test(file),
    test: (lines, i) =>
      CAST.test(lines[i]) &&
      !COMMENT_ONLY.test(lines[i]) &&
      !lines
        .slice(Math.max(0, i - 6), i + 1)
        .some((l) => /safe because/i.test(l)),
  },
  "brand-casing": {
    fix: 'Write "openstatus", or "Openstatus" at the start of a sentence.',
    files: CONTENT,
    test: (lines, i) => /\bOpenStatus\b/.test(lines[i]),
  },
  "nav-path-arrow": {
    fix: "Write click paths with `>`: Settings > Integrations.",
    files: CONTENT,
    test: (lines, i) => /\bSettings →/.test(lines[i]),
  },
  "competitor-link": {
    fix: "Name the competitor as plain text; do not link to it.",
    files: CONTENT,
    test: (lines, i) => COMPETITOR_LINK.test(lines[i]),
  },
  // oxlint rules; `oxlint.json` says which files each one covers.
  "trpc-input-is-named-schema": {
    fix: "Take the service input schema (`CreateXInput` from its `schemas.ts`).",
  },
  "trpc-procedure-verbs": {
    fix: "Name it `create` or `update`; other verbs are for real state changes.",
  },
  "trpc-mutation-is-tracked": {
    fix: "Add `.meta({ track: Events.X })`, or `.meta({ track: false })`.",
  },
  // React Compiler rules: what breaks a component once it is memoized for you.
  purity: {
    fix: "Do not call an impure function (`Date.now()`, `Math.random()`) during render; read it in an effect, an event handler or a `useState` initializer.",
  },
  "set-state-in-effect": {
    fix: "Derive the value during render or set it from the event that caused the change; an effect is for syncing with something outside React.",
  },
  refs: {
    fix: "Read or write `ref.current` in an effect or an event handler, not during render.",
  },
  "preserve-manual-memoization": {
    fix: "List every value the `useMemo` / `useCallback` reads, or drop the manual memoization.",
  },
  "use-memo": {
    fix: "Return a value from the `useMemo` callback and keep it free of side effects.",
  },
  "static-components": {
    fix: "Declare the component at module level, not inside another component's render.",
  },
  immutability: {
    fix: "Do not reassign or mutate a prop, state or render-scope variable after render; use state.",
  },
  // Design rules a line shows (docs/DESIGN.md).
  "transition-all": {
    fix: "Name the properties: `transition-colors`, `transition-opacity`, `transition-transform`, or `transition-[opacity,transform]`.",
    files: UI,
    skip: design,
    test: (lines, i) =>
      className(lines[i], /(?<![\w-])transition-all(?![\w-])/),
  },
  "space-utility": {
    fix: "Use `gap-*` on a flex or grid parent instead of `space-x-*` / `space-y-*`.",
    files: UI,
    skip: design,
    test: (lines, i) => className(lines[i], /(?<![\w-])-?space-[xy]-/),
  },
  "raw-palette-color": {
    fix: "Use a token (`foreground`, `muted-foreground`, `border`, `success`, `warning`, `info`, `destructive`), not a Tailwind palette class.",
    files: UI,
    skip: design,
    test: (lines, i) => className(lines[i], PALETTE),
  },
  "dark-color-override": {
    fix: "Dark mode comes from the tokens; drop the `dark:` color class or fix the token in `globals.css`.",
    files: UI,
    skip: design,
    test: (lines, i) =>
      className(
        lines[i],
        /(?<![\w-])dark:(?:[\w-]+:)*(?:text|bg|border|ring|fill|stroke|decoration|from|via|to)-/,
      ),
  },
  "ease-in": {
    fix: "`ease-out` for anything entering or leaving, `ease-in-out` for movement on screen. Never `ease-in`.",
    files: UI,
    skip: design,
    test: (lines, i) => className(lines[i], /(?<![\w-])ease-in(?![\w-])/),
  },
  "role-button": {
    fix: 'Render a `button` (or `<Button asChild>`); a `div` with `role="button"` loses keyboard and focus behaviour.',
    files: UI,
    skip: design,
    test: (lines, i) => /role=["']button["']/.test(lines[i]),
  },
  "hard-coded-radius": {
    fix: "Use a step of the themed scale (`rounded-sm`, `rounded-md`, `rounded-lg`); a fixed radius ignores `--radius`.",
    files: UI,
    skip: design,
    test: (lines, i) =>
      className(lines[i], /(?<![\w-])rounded(?:-[a-z]{1,2})?-\[/),
  },
  "blocks-bare-rounded": {
    fix: "Use `rounded-sm`, `rounded-md` or `rounded-lg`: a consumer's stock Tailwind resolves bare `rounded` to a fixed 0.25rem.",
    files: BLOCKS,
    skip: (file) => IS_TEST.test(file),
    test: (lines, i) => className(lines[i], /(?<![\w-])rounded(?![\w-])/),
  },
  "web-p-4": {
    fix: "The marketing site runs on a 12px rhythm: `p-3`, or `px-3 py-2` on a control. Only the demos keep `p-4`.",
    files: WEB,
    skip: (file) => IS_TEST.test(file) || WEB_DEMO.test(file),
    test: (lines, i) => className(lines[i], /(?<![\w-])p-4(?![\w-])/),
  },
  // Cross-links, the command menu and docs point at these ids.
  "card-without-anchor-id": {
    fix: 'Give the `FormCard` / `Section` an `id`, unique on its page: the kebab-cased title (`<FormCard id="retry-policy">`). Never rename a shipped one.',
    files: DASHBOARD_PAGE,
    skip: (file) =>
      IS_TEST.test(file) ||
      /\/app\/kit\/|\/components\/(?:common|content|ui)\//.test(file),
    test: (lines, i) => {
      if (!ANCHORED.test(lines[i]) || COMMENT_ONLY.test(lines[i])) return false;
      // A spread may carry the id; an inert section is a placeholder.
      return !/\sid=|\{\.\.\.|\sinert(?![\w-])/.test(openingTag(lines, i));
    },
  },
  // A cell function is not a component to the React Compiler rules, so these
  // two pass lint. Both render on the server and again in the browser.
  "clock-in-table-cell": {
    fix: "Read the time with `useNow` (and `useHydrated` if the first paint matters) in a cell component; `new Date()` during render differs between server and browser.",
    files: DASHBOARD_TABLE,
    skip: (file) => IS_TEST.test(file),
    test: (lines, i) =>
      /\bnew Date\(\)|\bDate\.now\(\)/.test(lines[i]) &&
      !COMMENT_ONLY.test(lines[i]),
  },
  "inline-date-in-table-cell": {
    fix: "Render the date with `TableCellDate` (its `empty` prop covers a missing value); it formats after hydration and carries the absolute time on hover.",
    files: DASHBOARD_TABLE,
    skip: (file) => IS_TEST.test(file),
    test: (lines, i) =>
      /\bformatDate\(|\.toLocale(?:Date|Time)?String\(/.test(lines[i]) &&
      !COMMENT_ONLY.test(lines[i]),
  },
  // Inside an app kit, where the lint lock does not reach.
  "kit-arbitrary-value": {
    fix: "Use a step from the Tailwind scale or a token; a size no step covers is a named token in `globals.css`.",
    files: KIT,
    skip: (file) => IS_TEST.test(file),
    test: (lines, i) =>
      ARBITRARY_VALUE.test(lines[i]) && !COMMENT_ONLY.test(lines[i]),
  },
  "kit-part-without-fixture": {
    fix: "Render the part in `apps/<app>/src/fixtures/<name>.tsx`, list the fixture in `fixtures/index.ts`, and look at it: `pnpm ui:shots`.",
  },
  // In `src/hooks`: no wrapper hooks around a query.
  "no-restricted-imports": {
    fix: "Call `useQuery(trpc.x.queryOptions())` in the component instead of wrapping it in a hook.",
  },
};

type Counts = Record<string, Record<string, number>>;
type Found = { counts: Counts; lines: Record<string, string[]> };

function record(found: Found, name: string, file: string, line: number) {
  found.counts[name] ??= {};
  found.counts[name][file] = (found.counts[name][file] ?? 0) + 1;
  (found.lines[`${name} ${file}`] ??= []).push(`${file}:${line}`);
}

function lint(found: Found) {
  let output: string;
  try {
    output = execFileSync(
      join(REPO_ROOT, "node_modules/.bin/oxlint"),
      ["-c", LINT_CONFIG, "-f", "json", ...LINT_PATHS],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
  } catch (error) {
    // oxlint exits non-zero when it reports anything.
    output = (error as { stdout?: string }).stdout ?? "";
  }
  let diagnostics: {
    code: string;
    filename: string;
    labels: { span: { line: number } }[];
  }[];
  try {
    ({ diagnostics } = JSON.parse(output));
  } catch {
    throw new Error(`oxlint printed no JSON report:\n${output}`);
  }
  for (const d of diagnostics) {
    const rule = /^\w+\((.+)\)$/.exec(d.code)?.[1];
    if (!rule || !(rule in METRICS)) {
      throw new Error(`oxlint.json enables "${d.code}", which has no metric.`);
    }
    const file = relative(REPO_ROOT, resolve(REPO_ROOT, d.filename)).replaceAll(
      "\\",
      "/",
    );
    if (IGNORED.some((p) => p.test(file))) continue;
    record(found, rule, file, d.labels[0]?.span.line ?? 0);
  }
}

const FIXTURE_IMPORT =
  /import\s+\{([^}]*)\}\s+from\s+"@\/(components\/(?:common|content)\/[^"]+)"/g;
const EXPORTED_PART = /^export (?:async )?(?:function|const) ([A-Z]\w*)/;

/** Every exported part of a kit file is imported by a registered fixture. */
function fixtures(found: Found, texts: Map<string, string>) {
  for (const app of FIXTURE_APPS) {
    const src = `apps/${app}/src/`;
    const index = texts.get(`${src}fixtures/index.ts`) ?? "";
    const shown = new Set<string>();
    for (const [file, text] of texts) {
      const name = /^fixtures\/([\w-]+)\.tsx$/.exec(file.slice(src.length));
      if (!file.startsWith(src) || !name) continue;
      // An unlisted fixture is on no page, so it shows nothing.
      if (!index.includes(`"./${name[1]}"`)) continue;
      for (const [, names, module] of text.matchAll(FIXTURE_IMPORT)) {
        for (const part of names.split(",")) {
          const imported = part.trim().split(/\s+as\s+/)[0];
          if (imported) shown.add(`${src}${module}.tsx ${imported}`);
        }
      }
    }
    for (const [file, text] of texts) {
      if (!file.startsWith(src) || !KIT.test(file) || IS_TEST.test(file))
        continue;
      const lines = text.split("\n");
      lines.forEach((line, i) => {
        const part = EXPORTED_PART.exec(line)?.[1];
        // `export {` opens a list with one name per line.
        const listed =
          lines.slice(0, i).findLast((l) => /^\S/.test(l)) === "export {"
            ? /^  (?:\w+ as )?([A-Z]\w*),$/.exec(line)?.[1]
            : undefined;
        const name = part ?? listed;
        if (name && !shown.has(`${file} ${name}`)) {
          record(found, "kit-part-without-fixture", file, i + 1);
        }
      });
    }
  }
}

function scan(): Found {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "apps",
      "packages",
      "scripts",
      "tooling",
    ],
    { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\n")
    .filter(
      (f) =>
        (CODE.test(f) || CONTENT.test(f)) && !IGNORED.some((p) => p.test(f)),
    );

  const found: Found = { counts: {}, lines: {} };
  const texts = new Map<string, string>();
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(REPO_ROOT, file), "utf8");
    } catch {
      continue; // deleted in the working tree
    }
    texts.set(file, text);
    const lines = text.split("\n");
    for (const [name, metric] of Object.entries(METRICS)) {
      if (!metric.test || metric.skip?.(file)) continue;
      if (!(metric.files ?? CODE).test(file)) continue;
      for (let i = 0; i < lines.length; i++) {
        if (metric.test(lines, i)) record(found, name, file, i + 1);
      }
    }
  }
  lint(found);
  fixtures(found, texts);
  return found;
}

function sorted(counts: Counts): Counts {
  return Object.fromEntries(
    Object.keys(METRICS)
      .filter((name) => Object.keys(counts[name] ?? {}).length > 0)
      .map((name) => [
        name,
        Object.fromEntries(
          Object.entries(counts[name]).sort(([a], [b]) => a.localeCompare(b)),
        ),
      ]),
  );
}

const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Counts;
const { counts, lines } = scan();

if (process.argv.includes("--update")) {
  const next: Counts = {};
  for (const name of Object.keys(METRICS)) {
    for (const [file, allowed] of Object.entries(baseline[name] ?? {})) {
      const now = Math.min(counts[name]?.[file] ?? 0, allowed);
      if (now > 0) (next[name] ??= {})[file] = now;
    }
  }
  writeFileSync(BASELINE, `${JSON.stringify(sorted(next), null, 2)}\n`);
  console.log("Lowered tooling/ratchet/baseline.json to the current counts.");
}

const seed = process.argv[process.argv.indexOf("--seed") + 1];
if (process.argv.includes("--seed")) {
  if (!(seed in METRICS)) throw new Error(`Unknown metric "${seed}".`);
  if (baseline[seed]) throw new Error(`"${seed}" already has a baseline.`);
  const next = { ...baseline, [seed]: counts[seed] ?? {} };
  writeFileSync(BASELINE, `${JSON.stringify(sorted(next), null, 2)}\n`);
  console.log(`Seeded "${seed}" in tooling/ratchet/baseline.json.`);
}

const allowed = JSON.parse(readFileSync(BASELINE, "utf8")) as Counts;
const added: string[] = [];
const improved: string[] = [];
for (const [name, metric] of Object.entries(METRICS)) {
  const files = new Set([
    ...Object.keys(counts[name] ?? {}),
    ...Object.keys(allowed[name] ?? {}),
  ]);
  for (const file of [...files].sort()) {
    const now = counts[name]?.[file] ?? 0;
    const max = allowed[name]?.[file] ?? 0;
    if (now > max) {
      added.push(
        `${name}: ${file} has ${now}, baseline allows ${max}\n    ${(lines[`${name} ${file}`] ?? []).join(" ")}\n    ${metric.fix}`,
      );
    } else if (now < max) {
      improved.push(`${name}: ${file} is down to ${now} from ${max}`);
    }
  }
}

if (added.length > 0) {
  console.error("New violations of a ratcheted rule:");
  for (const line of added) console.error(`  ${line}`);
}
if (improved.length > 0) {
  console.error(
    "Baseline is stale. Run `pnpm check:ratchet --update` to lower it:",
  );
  for (const line of improved) console.error(`  ${line}`);
}
if (added.length > 0 || improved.length > 0) process.exit(1);

const total = Object.values(allowed)
  .flatMap((files) => Object.values(files))
  .reduce((sum, n) => sum + n, 0);
console.log(`No new violations (${total} left in the baseline).`);
