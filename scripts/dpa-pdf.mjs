#!/usr/bin/env node
// Build a signable PDF of the Data Processing Agreement for a customer who
// asked for one. The MDX is the only source: this prints the rendered /dpa
// page and adds what a signed copy needs: the customer's party block, the
// sub-processor list of /subprocessors inlined as Annex 1, and a signature
// page. Without --customer it rebuilds the default template that is committed
// and served at /assets/dpa.pdf: run it whenever dpa.mdx or subprocessors.mdx
// changes. A customer copy is built per request and not committed.
//
//   node scripts/dpa-pdf.mjs                                # the default template
//   node scripts/dpa-pdf.mjs --check                        # is the template stale? (CI)
//   node scripts/dpa-pdf.mjs --customer "Acme GmbH" --address "Street 1, 12345 Berlin, Germany" --contact "privacy@acme.com"
//   node scripts/dpa-pdf.mjs --base http://localhost:3111   # default :3000, needs `pnpm dev` in apps/web
//   node scripts/dpa-pdf.mjs --name "Jane Doe" --title "CEO" --signature ./sig.png
//
// Without --customer the party block is two blank lines; without --signature
// the openstatus line stays blank, to be signed by hand.
// Output: apps/web/public/assets/dpa.pdf without --customer, else
// .screenshots/dpa/dpa-<customer>.pdf (gitignored). Overridable with --out.
//
// A PDF is not byte-reproducible and CI has no browser, so staleness is
// tracked by a hash of the two MDX sources, written next to this script
// whenever the template is rebuilt. Layout changes in this file are not
// covered: rebuild by hand after one.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = "apps/web/public/assets/dpa.pdf";
const SITE = "https://www.openstatus.dev";
const SOURCE = join(repo, "apps/web/src/content/pages/unrelated/dpa.mdx");
const SUBPROCESSORS = join(
  repo,
  "apps/web/src/content/pages/unrelated/subprocessors.mdx",
);
const STAMP = join(repo, "scripts/dpa-pdf.sha256");

function sourceHash() {
  const hash = createHash("sha256");
  for (const file of [SOURCE, SUBPROCESSORS]) hash.update(readFileSync(file));
  return hash.digest("hex");
}

const flags = {};
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++)
  if (args[i].startsWith("--")) flags[args[i].slice(2)] = args[++i];

if ("check" in flags) {
  const recorded = existsSync(STAMP) ? readFileSync(STAMP, "utf8").trim() : "";
  if (!existsSync(join(repo, TEMPLATE)) || recorded !== sourceHash()) {
    console.error(
      `${TEMPLATE} is older than dpa.mdx or subprocessors.mdx.\n` +
        "Rebuild it and commit the result: pnpm --filter @openstatus/web dev, then node scripts/dpa-pdf.mjs",
    );
    process.exit(1);
  }
  console.log(`${TEMPLATE} matches its sources.`);
  process.exit(0);
}

const base = (flags.base ?? "http://localhost:3000").replace(/\/$/, "");
const slug = (flags.customer ?? "blank")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");
const out = resolve(
  flags.out ??
    (flags.customer
      ? join(repo, ".screenshots/dpa", `dpa-${slug}.pdf`)
      : join(repo, TEMPLATE)),
);
mkdirSync(dirname(out), { recursive: true });
// The values land in the page's HTML.
const escapeHtml = (text) =>
  text?.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

const updated = /^publishedAt:\s*"(\d{4}-\d{2}-\d{2})"/m.exec(
  readFileSync(SOURCE, "utf8"),
)?.[1];
if (!updated) throw new Error(`no publishedAt in ${SOURCE}`);
const updatedLabel = new Date(`${updated}T00:00:00Z`).toLocaleDateString(
  "en-GB",
  { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" },
);

const docTitle = `openstatus Data Processing Agreement, ${updated}`;

let signature = "";
if (flags.signature) {
  const mime = { ".png": "image/png", ".svg": "image/svg+xml" }[
    extname(flags.signature)
  ];
  if (!mime) throw new Error("--signature takes a .png or .svg");
  signature = `data:${mime};base64,${readFileSync(flags.signature).toString("base64")}`;
}

// agent-browser from PATH, else the copy `dev-stack.mjs tools` fetched.
const bin = (() => {
  const which = spawnSync("which", ["agent-browser"], { encoding: "utf8" });
  if (which.status === 0) return which.stdout.trim();
  const cached = join(
    repo,
    "node_modules/.cache/openstatus-tools/node_modules/.bin/agent-browser",
  );
  if (existsSync(cached)) return cached;
  console.error(
    "agent-browser not found: node scripts/dev-stack.mjs tools, or npm i -g agent-browser",
  );
  process.exit(1);
})();
const env = { ...process.env, AGENT_BROWSER_DEFAULT_TIMEOUT: "120000" };
if (
  !env.AGENT_BROWSER_EXECUTABLE_PATH &&
  existsSync("/opt/pw-browsers/chromium")
)
  env.AGENT_BROWSER_EXECUTABLE_PATH = "/opt/pw-browsers/chromium";

const session = `dpa-pdf-${process.pid}`;
function ab(...cmd) {
  const r = spawnSync(bin, ["--session", session, ...cmd], {
    encoding: "utf8",
    env,
  });
  if (r.status !== 0)
    throw new Error(
      `agent-browser ${cmd[0]}: ${(r.stderr || r.stdout).trim()}`,
    );
  return r.stdout.trim();
}

const FOOTER = "font: 8pt system-ui, sans-serif; color: #666;";
const CSS = `
@page {
  size: A4;
  margin: 22mm 20mm;
  @bottom-left { content: "openstatus Data Processing Agreement, ${updatedLabel}"; ${FOOTER} }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); ${FOOTER} }
}
html, body { background: #fff !important; color: #111 !important; }
body { margin: 0; font-size: 10.5pt; }
[data-slot=prose] { max-width: none; color: #111; }
[data-slot=prose] :is(h1, h2, strong, a) { color: #111; }
[data-slot=prose] h1 { font-size: 20pt; margin-bottom: 4pt; }
[data-slot=prose] h2 { font-size: 12pt; break-after: avoid; }
[data-slot=prose] :is(p, li) { break-inside: avoid; }
[data-slot=prose] p:has(> strong:only-child) { break-after: avoid; }
.dpa-meta { color: #555; }
.dpa-parties, .dpa-sign { break-inside: avoid; }
.dpa-sign { break-before: page; }
.dpa-sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 32pt; }
.dpa-line { border-bottom: 1px solid #111; height: 48pt; position: relative; }
.dpa-line img { position: absolute; bottom: 2pt; left: 0; max-height: 44pt; }
.dpa-field { display: flex; gap: 6pt; margin-top: 8pt; }
.dpa-field span:last-child { flex: 1; border-bottom: 1px solid #111; }
.dpa-field span.filled { border-bottom: 0; }
.dpa-annex { columns: 2; column-gap: 24pt; }
.dpa-annex p { break-after: avoid; margin: 0; font-weight: 600; }
.dpa-annex ul { break-inside: avoid; margin: 2pt 0 8pt; }
.dpa-annex-notes { margin-top: 8pt; }
.dpa-blank { display: block; border-bottom: 1px solid #111; height: 20pt; }
`;

// Runs on /subprocessors: the vendor entries, and the notes that follow them.
function readSubprocessors() {
  const prose = document.querySelector("[data-slot=prose]");
  const lists = [...prose.querySelectorAll("ul")];
  const last = lists.at(-1);
  if (!last) return JSON.stringify({ error: "no list" });
  const vendors = lists
    .map((ul) => ul.previousElementSibling.outerHTML + ul.outerHTML)
    .join("");
  let notes = "";
  for (let el = last.nextElementSibling; el; el = el.nextElementSibling)
    notes += el.outerHTML;
  return JSON.stringify({ vendors, notes });
}

// Runs on /dpa. Keeps the article, drops the site chrome, and adds the
// party block and the signature page around it.
function decorate({
  css,
  docTitle,
  site,
  updatedLabel,
  signature,
  name,
  title,
  customer,
  address,
  contact,
  subprocessors,
}) {
  const prose = document.querySelector("[data-slot=prose]");
  if (!prose) return "no prose";
  document.documentElement.classList.remove("dark");
  document.documentElement.style.colorScheme = "light";
  document.body.replaceChildren(prose);
  document.head.append(
    Object.assign(document.createElement("style"), { textContent: css }),
  );

  // How to request a signed copy makes no sense inside the signed copy.
  const pointer = [...prose.querySelectorAll("p")].find((p) =>
    p.textContent.includes("needs a signed copy"),
  );
  if (!pointer) return "no signed-copy paragraph";
  pointer.remove();

  const annex = prose.querySelector("#annex-1-sub-processors");
  if (!annex) return "no annex 1 heading";
  annex.nextElementSibling.outerHTML = `
    <p>As of ${updatedLabel}. The current list is at ${site}/subprocessors.</p>
    <div class="dpa-annex">${subprocessors.vendors}</div>
    <div class="dpa-annex-notes">${subprocessors.notes}</div>`;

  // Site-relative links would otherwise point at the dev server.
  for (const a of prose.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (href.startsWith("/")) a.setAttribute("href", site + href);
  }

  const h1 = prose.querySelector("h1");
  const lead = h1.nextElementSibling;
  lead.outerHTML = `
    <p class="dpa-meta">Last updated: ${updatedLabel}</p>
    <div class="dpa-parties">
      <p><strong>Customer</strong> (company name and address)</p>
      ${
        customer
          ? `<p>${customer}${address ? `<br>${address}` : ""}${contact ? `<br>Contact for data protection: ${contact}` : ""}</p>`
          : '<span class="dpa-blank"></span><span class="dpa-blank"></span>'
      }
    </div>`;

  const field = (label, value) =>
    `<div class="dpa-field"><span>${label}:</span><span class="${value ? "filled" : ""}">${value ?? ""}</span></div>`;
  prose.insertAdjacentHTML(
    "beforeend",
    `<section class="dpa-sign">
      <h2>Signatures</h2>
      <p>The parties agree to this Data Processing Agreement as of the dates signed.</p>
      <div class="dpa-sign-grid">
        <div>
          <p><strong>OpenStatus SARL</strong></p>
          <div class="dpa-line">${signature ? `<img src="${signature}" alt="">` : ""}</div>
          ${field("Name", name)}${field("Title", title)}${field("Date", "")}
        </div>
        <div>
          <p><strong>${customer ?? "Customer"}</strong></p>
          <div class="dpa-line"></div>
          ${field("Name", "")}${field("Title", "")}${field("Date", "")}
        </div>
      </div>
    </section>`,
  );
  document.title = docTitle;
  return "ok";
}

try {
  ab("open", `${base}/subprocessors`);
  ab("wait", "[data-slot=prose] ul");
  const subprocessors = JSON.parse(
    JSON.parse(ab("eval", `(${readSubprocessors.toString()})()`)),
  );
  if (subprocessors.error)
    throw new Error(`could not read /subprocessors: ${subprocessors.error}`);
  ab("open", `${base}/dpa`);
  ab("wait", "[data-slot=prose] h2");
  const input = {
    css: CSS,
    docTitle,
    site: SITE,
    updatedLabel,
    signature,
    name: escapeHtml(flags.name),
    title: escapeHtml(flags.title),
    customer: escapeHtml(flags.customer),
    address: escapeHtml(flags.address),
    contact: escapeHtml(flags.contact),
    subprocessors,
  };
  const result = JSON.parse(
    ab("eval", `(${decorate.toString()})(${JSON.stringify(input)})`),
  );
  if (result !== "ok") throw new Error(`could not decorate /dpa: ${result}`);
  ab("pdf", out);
  if (out === join(repo, TEMPLATE)) writeFileSync(STAMP, `${sourceHash()}\n`);
  console.log(out);
} finally {
  spawnSync(bin, ["--session", session, "close"], { env });
}
