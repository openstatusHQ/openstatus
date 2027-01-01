#!/usr/bin/env node
// Loads the dashboard's detail pages in a browser and fails on a hydration
// error. Runs on a copy of the repo with a throwaway sqld, so a dev server on
// :3001 and its database are left alone. Takes a few minutes.
//
//   node scripts/check-hydration.mjs                 # 12 loads a page
//   node scripts/check-hydration.mjs --loads=30 /monitors/1/overview
//
// A layout can hand a query to the browser while it is still loading. To make
// that order likely the copy delays database reads and the promises it sends.

import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import { loadPlaywright } from "./playwright.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const loads = Number(
  args.find((a) => a.startsWith("--loads="))?.slice("--loads=".length) ?? 12,
);
const only = args.filter((a) => a.startsWith("/"));
if (!Number.isInteger(loads) || loads < 1) {
  console.error("check-hydration: --loads takes a whole number above 0");
  process.exit(2);
}

// The seed's session for user 2 in workspace 1.
const COOKIES = [
  ["authjs.session-token", "seed-session-max"],
  ["workspace-slug", "love-openstatus"],
];
// What the seed lacks, written to the throwaway database only.
const FIXTURES = [
  "update monitor set job_type='heartbeat', heartbeat_token='hydration-check', heartbeat_period=300, heartbeat_grace=60 where id=4",
  "insert into incident_postmortem (incident_id,status,content,drafted_by) values (2,'draft','## Summary','user') on conflict(incident_id) do nothing",
  "insert into chat_session (id,workspace_id,user_id,title,messages,created_at,updated_at) values (901,1,2,'Hydration check','[]',1797000000000,1797000000000)",
  "insert into webhook_endpoint (id,workspace_id,url,description,event_types,secret) values (901,1,'https://example.test/hook','Hydration check','[]','throwaway')",
  // a pending draft renders its local-time expiry in the list and on the review screen
  'insert into draft (id,workspace_id,verb,scope_group,input,status,drafted_by,created_by,updated_by,expires_at) values (901,1,\'statusReport.create\',\'incidents\',\'{"title":"Hydration check","status":"investigating","message":"We are looking into it.","date":"2026-01-01T00:00:00.000Z","pageId":1,"pageComponentIds":[]}\',\'pending\',\'agent\',2,2,4102444800) on conflict(id) do nothing',
  // a pending rotation renders the local-time "previous URL keeps working until …" note
  "insert into alert_source (id,workspace_id,name,kind,token,previous_token,previous_token_expires_at,verify,signing_secret) values (901,1,'Hydration check','grafana','hydration-check','hydration-previous',4102444800,'{\"mode\":\"hmac\",\"header\":\"x-grafana-alerting-signature\",\"encoding\":\"hex\"}','throwaway-secret') on conflict(id) do nothing",
];
const PAGES = [
  "/monitors/1/overview",
  "/monitors/4/overview",
  "/monitors/4/edit",
  "/incidents/1",
  "/incidents/2",
  "/status-pages/1/status-reports/1",
  "/status-pages/1/maintenances/1",
  "/status-pages/1/history",
  "/drafts",
  "/drafts/901",
  "/chat/901",
  "/developers/webhooks/901",
  "/agents/playbooks/postmortem",
  "/on-call/sources/901",
];

function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

const git = (...a) =>
  execFileSync("git", a, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });

/** Tracked and unignored files, plus each `node_modules` as a copy-on-write clone. */
function copyRepo(to) {
  for (const file of git("ls-files", "-co", "--exclude-standard", "-z").split(
    "\0",
  )) {
    if (!file || !existsSync(join(repo, file))) continue;
    mkdirSync(dirname(join(to, file)), { recursive: true });
    cpSync(join(repo, file), join(to, file));
  }
  const modules = execFileSync(
    "find",
    [".", "-maxdepth", "4", "-name", "node_modules", "-type", "d", "-prune"],
    { cwd: repo, encoding: "utf8" },
  )
    .split("\n")
    .filter((dir) => dir && !dir.slice(2).includes("node_modules/"));
  const clone =
    process.platform === "darwin" ? ["-Rc"] : ["-R", "--reflink=auto"];
  for (const dir of modules) {
    mkdirSync(dirname(join(to, dir)), { recursive: true });
    execFileSync("cp", [...clone, join(repo, dir), join(to, dir)]);
  }
}

/** Resolves each promise the layout sends up to 700ms late. */
function delayPendingQueries(to) {
  const file = join(to, "packages/api/src/rsc.ts");
  const source = readFileSync(file, "utf8");
  const call = "{ state: dehydrate(queryClient) }";
  if (!source.includes(call)) {
    throw new Error(`packages/api/src/rsc.ts no longer has \`${call}\``);
  }
  writeFileSync(
    file,
    `${source.replace(call, "{ state: late(dehydrate(queryClient)) }")}
function late(state: ReturnType<typeof dehydrate>) {
  for (const query of state.queries) {
    if (!query.promise) continue;
    const ms = Math.random() * 700;
    query.promise = query.promise.then(
      (data) => new Promise((done) => setTimeout(() => done(data), ms)),
    );
    query.promise.catch(() => {});
  }
  return state;
}
`,
  );
}

/** Forwards to sqld after 5 to 200ms, like a database that is not local. */
function slowDatabase(target, port) {
  return http
    .createServer((req, res) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () =>
        setTimeout(
          () => {
            // host and port are sqld's own: a request cannot pick another
            const { hostname, port: dbPort, host } = new URL(target);
            const { pathname, search } = new URL(req.url, "http://sqld");
            const upstream = http.request(
              {
                hostname,
                port: dbPort,
                path: pathname + search,
                method: req.method,
                headers: { ...req.headers, host },
              },
              (answer) => {
                res.writeHead(answer.statusCode, answer.headers);
                answer.pipe(res);
              },
            );
            upstream.on("error", () => {
              res.statusCode = 502;
              res.end();
            });
            upstream.end(Buffer.concat(chunks));
          },
          5 + Math.random() * 195,
        ),
      );
    })
    .listen(port, "127.0.0.1");
}

const sqld = /^sqld: (.+)$/m.exec(
  execFileSync("node", [join(repo, "scripts/dev-stack.mjs"), "tools"], {
    encoding: "utf8",
  }),
)?.[1];
if (!sqld) throw new Error("dev-stack.mjs tools printed no sqld path");

const [dbPort, proxyPort, webPort] = [
  await freePort(),
  await freePort(),
  await freePort(),
];
const dir = mkdtempSync(join(tmpdir(), "openstatus-hydration-"));
const copy = join(dir, "repo");
const dbUrl = `http://127.0.0.1:${dbPort}`;
const web = `http://localhost:${webPort}`;
const children = [];
let proxy;
let browser;

function cleanup() {
  for (const child of children) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
  proxy?.close();
  rmSync(dir, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    cleanup();
    process.exit(130);
  });
}

async function answers(url, tries) {
  for (let i = 0; i < tries; i++) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`nothing answered on ${url}`);
}

async function sql(statements) {
  const res = await fetch(`${dbUrl}/v2/pipeline`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      requests: statements.map((sql) => ({ type: "execute", stmt: { sql } })),
    }),
  });
  for (const result of (await res.json()).results) {
    if (result.type === "error") throw new Error(result.error.message);
  }
}

let failed = 0;
try {
  const { chromium } = await loadPlaywright();
  console.log("check-hydration: copying the repo");
  copyRepo(copy);
  delayPendingQueries(copy);

  children.push(
    spawn(
      sqld,
      [
        "--db-path",
        join(dir, "db"),
        "--http-listen-addr",
        `127.0.0.1:${dbPort}`,
      ],
      { stdio: "ignore", detached: true },
    ),
  );
  await answers(`${dbUrl}/health`, 40);
  const dbEnv = {
    ...process.env,
    DATABASE_URL: dbUrl,
    DATABASE_AUTH_TOKEN: "basic:token",
  };
  for (const step of ["migrate", "seed"]) {
    execFileSync("pnpm", ["--filter", "@openstatus/db", step], {
      cwd: copy,
      env: dbEnv,
      stdio: "ignore",
    });
  }
  await sql(FIXTURES);
  proxy = slowDatabase(dbUrl, proxyPort);

  // The developer's .env where there is one: it holds the auth secret.
  const dashboard = join(repo, "apps/dashboard");
  const envFile = [".env", ".env.example"]
    .map((name) => join(dashboard, name))
    .find(existsSync);
  const env = { ...process.env, ...parseEnv(readFileSync(envFile, "utf8")) };
  for (const key of Object.keys(env)) {
    if (/SENTRY/.test(key)) env[key] = "";
    if (/^(NEXT_PUBLIC_URL|AUTH_URL|NEXTAUTH_URL)$/.test(key)) env[key] = web;
  }
  delete env.NODE_ENV;
  Object.assign(env, {
    DATABASE_URL: `http://127.0.0.1:${proxyPort}`,
    AUTH_DRIZZLE_URL: `http://127.0.0.1:${proxyPort}`,
    DATABASE_AUTH_TOKEN: "basic:token",
    AUTH_SECRET: env.AUTH_SECRET || "hydration-check",
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(webPort),
    OPENSTATUS_FEATURES: [env.OPENSTATUS_FEATURES, "alerts"]
      .filter(Boolean)
      .join(","),
  });
  const log = openSync(join(dir, "next.log"), "w");
  children.push(
    spawn(
      process.execPath,
      ["node_modules/next/dist/bin/next", "dev", "--turbopack"],
      {
        cwd: join(copy, "apps/dashboard"),
        env,
        detached: true,
        stdio: ["ignore", log, log],
      },
    ),
  );
  await answers(`${web}/login`, 240);

  browser = await chromium.launch();
  const pages = only.length > 0 ? only : PAGES;
  console.log(`check-hydration: ${loads} loads of ${pages.length} pages`);

  for (const path of pages) {
    const errors = new Set();
    let bad = 0;
    let next = 0;
    const load = async () => {
      const context = await browser.newContext({
        viewport: { width: 1300, height: 900 },
      });
      await context.addCookies(
        COOKIES.map(([name, value]) => ({ name, value, url: web })),
      );
      const page = await context.newPage();
      const seen = [];
      // what kept the page from being checked: not a hydration error
      const broken = [];
      page.on("pageerror", (error) => seen.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") seen.push(message.text());
      });
      try {
        const response = await page.goto(web + path, {
          timeout: 120_000,
          waitUntil: "load",
        });
        if (response.status() >= 400) {
          broken.push(`HTTP ${response.status()}`);
        }
        if (await page.locator("text=This page could not be found").count()) {
          broken.push("the page rendered not-found");
        }
        // a failed session redirects to /login, which has nothing to hydrate
        const landed = new URL(page.url()).pathname;
        if (landed !== path) broken.push(`redirected to ${landed}`);
        // delayed queries still stream in after `load`; a page that polls
        // never goes idle, and what it logged by then is still read
        await page
          .waitForLoadState("networkidle", { timeout: 15_000 })
          .catch(() => {});
        await page.waitForTimeout(500);
      } catch (error) {
        broken.push(error.message);
      }
      const found = [
        ...seen.filter((text) => /hydrat/i.test(text)),
        ...broken.map((text) => `not checked: ${text}`),
      ];
      if (found.length > 0) {
        bad++;
        errors.add(found[0].replace(/\s+/g, " ").slice(0, 400));
      }
      await context.close();
    };
    // one warm load compiles the route, then four at a time
    await load();
    bad = 0;
    errors.clear();
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (next++ < loads) await load();
      }),
    );
    failed += bad;
    console.log(`${bad === 0 ? "ok  " : "FAIL"} ${path}: ${bad}/${loads}`);
    for (const error of errors) console.log(`       ${error}`);
  }
} catch (error) {
  console.error(`check-hydration: ${error.message}`);
  failed = failed || 1;
} finally {
  await browser?.close();
  cleanup();
}
console.log(
  failed === 0
    ? "check-hydration: no hydration errors"
    : "check-hydration: failed",
);
process.exit(failed === 0 ? 0 : 1);
