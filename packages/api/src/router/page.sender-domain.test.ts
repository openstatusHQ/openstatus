import { db, eq } from "@openstatus/db";
import {
  page,
  selectWorkspaceSchema,
  workspace,
} from "@openstatus/db/src/schema";
import { TRPCError } from "@trpc/server";
import { afterEach, beforeEach, expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

const RECORDS = [
  {
    record: "SPF",
    name: "send",
    type: "MX",
    ttl: "Auto",
    status: "not_started",
    value: "feedback-smtp.us-east-1.amazonses.com",
    priority: 10,
  },
  {
    record: "DKIM",
    name: "resend._domainkey",
    type: "TXT",
    ttl: "Auto",
    status: "not_started",
    value: "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQ",
  },
];

type Call = { method: string; path: string; body?: unknown };

let calls: Call[];
let domainStatus: string;
let removedOnResend: Set<string>;
const realFetch = globalThis.fetch;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Stands in for the Resend domains API; nothing leaves the process.
function fakeResend(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(input.toString());
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(init.body.toString()) : undefined;
  calls.push({ method, path: url.pathname, body });

  if (method === "POST" && url.pathname === "/domains") {
    const n = calls.filter((c) => c.method === "POST").length;
    return Promise.resolve(
      json({
        id: `re_${n}`,
        name: body.name,
        status: "not_started",
        created_at: "2026-12-14T00:00:00Z",
        region: "us-east-1",
        records: RECORDS,
      }),
    );
  }
  const match = url.pathname.match(/^\/domains\/([^/]+)(\/verify)?$/);
  if (match && removedOnResend.has(match[1])) {
    return Promise.resolve(
      json(
        { statusCode: 404, name: "not_found", message: "Domain not found" },
        404,
      ),
    );
  }
  if (match && method === "GET") {
    return Promise.resolve(
      json({
        object: "domain",
        id: match[1],
        name: "acme.test",
        status: domainStatus,
        created_at: "2026-12-14T00:00:00Z",
        region: "us-east-1",
        records: RECORDS,
      }),
    );
  }
  if (match && method === "POST" && match[2]) {
    return Promise.resolve(json({ object: "domain", id: match[1] }));
  }
  if (match && method === "DELETE") {
    return Promise.resolve(
      json({ object: "domain", id: match[1], deleted: true }),
    );
  }
  return Promise.reject(new Error(`unexpected request ${method} ${url}`));
}

async function caller() {
  const ctx = createInnerTRPCContext({
    req: undefined,
    session: { user: { id: "1" } },
    workspace: selectWorkspaceSchema.parse(
      await db.select().from(workspace).where(eq(workspace.id, 1)).get(),
    ),
  });
  return edgeRouter.createCaller(ctx);
}

async function senderColumns(id: number) {
  const row = await db.select().from(page).where(eq(page.id, id)).get();
  return {
    senderDomain: row?.senderDomain,
    resendId: row?.senderDomainResendId,
    status: row?.senderDomainStatus,
  };
}

async function reset() {
  await db
    .update(page)
    .set({
      senderDomain: null,
      senderDomainResendId: null,
      senderDomainStatus: null,
    })
    .where(eq(page.workspaceId, 1));
}

beforeEach(async () => {
  calls = [];
  domainStatus = "not_started";
  removedOnResend = new Set();
  await reset();
  globalThis.fetch = fakeResend as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  await reset();
});

test("page.updateSenderDomain registers the domain and replaces the old one", async () => {
  const trpc = await caller();

  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });
  expect(calls).toEqual([
    { method: "POST", path: "/domains", body: { name: "acme.test" } },
  ]);
  expect(await senderColumns(1)).toEqual({
    senderDomain: "acme.test",
    resendId: "re_1",
    status: "not_started",
  });

  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "mail.acme.test" });
  expect(calls.slice(1)).toEqual([
    { method: "POST", path: "/domains", body: { name: "mail.acme.test" } },
    { method: "DELETE", path: "/domains/re_1", body: undefined },
  ]);
  expect((await senderColumns(1)).resendId).toBe("re_2");
});

test("page.updateSenderDomain clears the domain and removes it from Resend", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });

  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "" });

  expect(calls.at(-1)).toEqual({
    method: "DELETE",
    path: "/domains/re_1",
    body: undefined,
  });
  expect(await senderColumns(1)).toEqual({
    senderDomain: null,
    resendId: null,
    status: null,
  });
});

test("page.updateSenderDomain is a no-op when the domain is unchanged", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });

  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "ACME.test" });

  expect(calls).toHaveLength(1);
});

test("page.updateSenderDomain rejects a taken domain before calling Resend", async () => {
  await db
    .update(page)
    .set({ senderDomain: "taken.test" })
    .where(eq(page.id, 2));
  const trpc = await caller();

  await expect(
    trpc.page.updateSenderDomain({ id: 1, senderDomain: "taken.test" }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(
    trpc.page.updateSenderDomain({ id: 1, senderDomain: "openstatus.dev" }),
  ).rejects.toBeInstanceOf(TRPCError);

  expect(calls).toHaveLength(0);
  expect((await senderColumns(1)).senderDomain).toBeNull();
});

test("page.getSenderDomain returns the DNS records and stores a new status", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });
  domainStatus = "verified";

  const result = await trpc.page.getSenderDomain({ id: 1 });

  expect(result?.status).toBe("verified");
  expect(result?.records.map((r) => r.type)).toEqual(["MX", "TXT"]);
  expect((await senderColumns(1)).status).toBe("verified");
});

test("page.getSenderDomain stops using a domain Resend no longer has", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });
  domainStatus = "verified";
  await trpc.page.getSenderDomain({ id: 1 });
  removedOnResend.add("re_1");

  const result = await trpc.page.getSenderDomain({ id: 1 });

  expect(result?.status).toBeNull();
  expect(result?.records).toEqual([]);
  expect(await senderColumns(1)).toEqual({
    senderDomain: "acme.test",
    resendId: "re_1",
    status: null,
  });
});

test("page.updateSenderDomain registers a domain Resend lost again", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });
  removedOnResend.add("re_1");
  await trpc.page.getSenderDomain({ id: 1 });

  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });

  expect(await senderColumns(1)).toEqual({
    senderDomain: "acme.test",
    resendId: "re_2",
    status: "not_started",
  });
});

test("page.verifySenderDomain asks Resend to check the records", async () => {
  const trpc = await caller();
  await trpc.page.updateSenderDomain({ id: 1, senderDomain: "acme.test" });

  await trpc.page.verifySenderDomain({ id: 1 });

  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/domains/re_1/verify",
  });
});

test("page.verifySenderDomain needs a domain first", async () => {
  const trpc = await caller();

  await expect(trpc.page.verifySenderDomain({ id: 1 })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  expect(calls).toHaveLength(0);
});
