// The step context a tutorial or flow receives. scripts/record.mjs drives it
// with a cursor and pacing for video; assert mode drives the same steps as
// plain Playwright actions (scripts/e2e/run.mjs). A mode supplies the moves that differ.
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createUi } from "../../tutorials/lib/ui.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

// Pinned in scripts/tutorials; pnpm does not hoist it to the repo root.
export function loadPlaywright() {
  return createRequire(join(repo, "scripts/tutorials/package.json"))(
    "playwright",
  );
}

export function createSql(db) {
  return async (statements) => {
    const res = await fetch(db, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ statements }),
    });
    if (!res.ok) throw new Error(`sqld ${res.status} at ${db}`);
    return (await res.json()).map((r) => {
      if (r.error) throw new Error(r.error.message);
      return r.results;
    });
  };
}

const hideDevChrome = () => {
  const mount = () => {
    const style = document.createElement("style");
    // Next's overlay, the dashboard's breakpoint badge and the status page's
    // dev-only settings button (it has no slot to select it by).
    style.textContent = `nextjs-portal, [data-slot=tailwind-indicator], div.fixed.right-4.bottom-4.z-50 { display: none !important; }`;
    document.head.appendChild(style);
  };
  if (document.head) mount();
  else addEventListener("DOMContentLoaded", mount);
};

// A browser context signed in as the seeded user, in the given theme.
export async function newContext(
  browser,
  {
    base,
    theme = "light",
    token = "seed-session-max",
    workspace = "love-openstatus",
    ...options
  },
) {
  const context = await browser.newContext({
    baseURL: base,
    colorScheme: theme,
    ...options,
  });
  await context.addCookies([
    { name: "authjs.session-token", value: token, url: base },
    { name: "workspace-slug", value: workspace, url: base },
  ]);
  await context.addInitScript((t) => localStorage.setItem("theme", t), theme);
  await context.addInitScript(hideDevChrome);
  return context;
}

// A broken image in a tutorial is worse than no tutorial: fail the run.
async function settle(page, localImagesOnly) {
  await page.waitForFunction(
    () => [...document.images].every((img) => img.complete),
    null,
    { timeout: 15000 },
  );
  // Off-canvas panels (collapsed right sidebar) keep their images in the DOM,
  // shifted sideways; below-the-fold images still count, a scroll shows them.
  const broken = await page.evaluate(
    (localOnly) =>
      [...document.images]
        .filter((img) => {
          if (img.naturalWidth !== 0) return false;
          if (
            localOnly &&
            new URL(img.currentSrc || img.src).host !== location.host
          )
            return false;
          if (!img.checkVisibility({ visibilityProperty: true })) return false;
          const r = img.getBoundingClientRect();
          return r.width > 0 && r.right > 0 && r.left < innerWidth;
        })
        .map((img) => img.currentSrc || img.src),
    localImagesOnly,
  );
  if (broken.length)
    throw new Error(
      `images failed to load:\n  ${[...new Set(broken)].join("\n  ")}`,
    );
}

// `mode` holds wait, moveTo, click, type, look, step, thumbnail and cut.
export function createContext({ page, context, sql, mode, localImagesOnly }) {
  const ctx = {
    page,
    sql,
    settle: () => settle(page, localImagesOnly),
    async goto(path) {
      await page.goto(path, { waitUntil: "networkidle" });
      await ctx.settle();
    },
    // Fail the run unless the app confirms the action, e.g. a "Saved" toast.
    async expect(text) {
      await page.getByText(text, { exact: true }).first().waitFor();
    },
    // Compile routes in Next dev before the first step, not mid-click.
    async warm(paths) {
      for (const path of paths) await context.request.get(path);
    },
    // Open the first page and mark where the video starts; everything before
    // (login, first load, cleanup) is cut. The label is the opening caption.
    async start(path, label) {
      if (path) await ctx.goto(path);
      await ctx.settle();
      ctx.startAt = Date.now() / 1000;
      if (label) ctx.step(label);
      await ctx.wait(1000);
    },
    ...mode,
  };
  return Object.assign(ctx, createUi(ctx));
}

// Real actions through Playwright's auto-waiting locators: no cursor, no
// pacing, nothing recorded. `onStep` gets each step() label.
export function assertMode(onStep) {
  const reach = async (locator) => {
    await locator.waitFor({ state: "visible" });
    await locator.scrollIntoViewIfNeeded();
  };
  return {
    wait: async () => {},
    async moveTo(locator) {
      await reach(locator);
      return locator.boundingBox();
    },
    click: (locator) => locator.click(),
    async type(locator, text) {
      await locator.click();
      await locator.pressSequentially(text);
    },
    look: reach,
    step: onStep,
    thumbnail: async () => {},
    cut: async () => {},
  };
}
