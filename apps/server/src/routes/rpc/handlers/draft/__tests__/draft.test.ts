import { db, eq } from "@openstatus/db";
import {
  type Scope,
  auditLog,
  draft,
  oauthClient,
  oauthGrant,
  statusReport,
} from "@openstatus/db/src/schema";
import {
  createPage,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { app } from "../../../../../index";

const REPORT = "openstatus.status_report.v1.StatusReportService";
const DRAFT = "openstatus.draft.v1.DraftService";

type Auth = Record<string, string>;

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

let workspaceId: number;
let userId: number;
let pageId: number;
let clientId: string;

async function tokenWith(scope: Scope[]): Promise<Auth> {
  const token = `os_oat_${crypto.randomUUID().replaceAll("-", "")}`;
  const later = new Date(Date.now() + 60 * 60 * 1000);
  await db.insert(oauthGrant).values({
    clientId,
    userId,
    workspaceId,
    scope,
    accessTokenHash: await sha256Hex(token),
    accessTokenExpiresAt: later,
    refreshTokenHash: await sha256Hex(`${token}-refresh`),
    refreshTokenExpiresAt: later,
  });
  return { Authorization: `Bearer ${token}` };
}

async function rpc(
  service: string,
  method: string,
  body: Record<string, unknown>,
  auth: Auth,
) {
  const res = await app.request(`/rpc/${service}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

const reportBody = (title: string) => ({
  title,
  status: "STATUS_REPORT_STATUS_INVESTIGATING",
  message: "We are looking into it.",
  date: new Date().toISOString(),
  pageId: String(pageId),
  pageComponentIds: [],
});

const reports = () =>
  db
    .select({ id: statusReport.id, title: statusReport.title })
    .from(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId))
    .all();

beforeAll(async () => {
  const fixture = await createTestWorkspace({ plan: "team" });
  workspaceId = fixture.workspace.id;
  userId = fixture.user.id;
  pageId = (await createPage(workspaceId)).id;
  clientId = `rpc-draft-${workspaceId}`;
  await db.insert(oauthClient).values({
    clientId,
    redirectUris: ["http://localhost/callback"],
  });
});

afterAll(async () => {
  // everything here is keyed on the workspace this suite created
  await db.delete(draft).where(eq(draft.workspaceId, workspaceId));
  await db
    .delete(statusReport)
    .where(eq(statusReport.workspaceId, workspaceId));
  await db.delete(oauthGrant).where(eq(oauthGrant.clientId, clientId));
  await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId));
});

describe("DraftService", () => {
  test("a draft token asks for a draft by name; a write token publishes it", async () => {
    const drafter = await tokenWith(["incidents:draft"]);
    const reader = await tokenWith(["incidents:read"]);
    const writer = await tokenWith(["incidents:write"]);

    // without `draft: true` a typed client would get no resource back: refused
    const implicit = await rpc(
      REPORT,
      "CreateStatusReport",
      reportBody("rpc-draft-saved"),
      drafter,
    );
    expect(implicit.status).toBe(403);
    expect(implicit.json.message).toContain("draft: true");
    expect(
      (await rpc(DRAFT, "ListDrafts", {}, drafter)).json.drafts ?? [],
    ).toEqual([]);

    const saved = await rpc(
      REPORT,
      "CreateStatusReport",
      { ...reportBody("rpc-draft-saved"), draft: true },
      drafter,
    );
    expect(saved.status).toBe(200);
    expect(saved.json.statusReport).toBeUndefined();
    expect(saved.json.draft).toMatchObject({
      verb: "statusReport.create",
      status: "DRAFT_STATUS_PENDING",
      title: "rpc-draft-saved",
      draftedBy: "agent",
    });
    const id: string = saved.json.draft.id;
    // nothing public exists
    expect(await reports()).toEqual([]);

    const listed = await rpc(DRAFT, "ListDrafts", {}, drafter);
    expect(listed.status).toBe(200);
    expect(listed.json.drafts.map((d: { id: string }) => d.id)).toContain(id);

    // a draft is unpublished text: `read` does not cover it
    expect((await rpc(DRAFT, "ListDrafts", {}, reader)).status).toBe(403);
    expect((await rpc(DRAFT, "GetDraft", { id }, reader)).status).toBe(403);

    // publishing needs write
    expect((await rpc(DRAFT, "PublishDraft", { id }, drafter)).status).toBe(
      403,
    );
    expect(await reports()).toEqual([]);

    // an edit on a version that is no longer the draft's is refused
    const version: string = saved.json.draft.version;
    const inputJson = JSON.stringify({
      ...JSON.parse(saved.json.draft.inputJson),
      message: "Edited before publishing.",
    });
    const edited = await rpc(
      DRAFT,
      "UpdateDraft",
      { id, version, inputJson },
      drafter,
    );
    expect(edited.status).toBe(200);
    expect(edited.json.draft.version).not.toBe(version);
    expect(
      (await rpc(DRAFT, "UpdateDraft", { id, version, inputJson }, drafter))
        .status,
    ).toBe(400);
    expect(
      (await rpc(DRAFT, "PublishDraft", { id, version }, writer)).status,
    ).toBe(400);

    const published = await rpc(
      DRAFT,
      "PublishDraft",
      { id, version: edited.json.draft.version, notify: false },
      writer,
    );
    expect(published.status).toBe(200);
    expect(published.json.draft.status).toBe("DRAFT_STATUS_PUBLISHED");
    // proto3 JSON leaves a false bool out
    expect(published.json.notified ?? false).toBe(false);
    expect((await reports()).map((r) => r.title)).toEqual(["rpc-draft-saved"]);

    // once: a conflict is `failed_precondition`, a 400 over Connect
    expect((await rpc(DRAFT, "PublishDraft", { id }, writer)).status).toBe(400);
  });

  test("a change to a report needs the report: its id is required", async () => {
    const drafter = await tokenWith(["incidents:draft"]);
    const bare = await rpc(
      REPORT,
      "AddStatusReportUpdate",
      { status: "STATUS_REPORT_STATUS_IDENTIFIED", message: "No report." },
      drafter,
    );
    expect(bare.status).toBe(400);
  });

  test("a write token runs the call, or asks for a draft; a draft token discards it", async () => {
    const drafter = await tokenWith(["incidents:draft"]);
    const writer = await tokenWith(["incidents:write"]);
    const before = (await reports()).length;

    const direct = await rpc(
      REPORT,
      "CreateStatusReport",
      reportBody("rpc-draft-direct"),
      writer,
    );
    expect(direct.status).toBe(200);
    expect(direct.json.draft).toBeUndefined();
    expect(direct.json.statusReport.title).toBe("rpc-draft-direct");
    expect(await reports()).toHaveLength(before + 1);

    const asked = await rpc(
      REPORT,
      "CreateStatusReport",
      { ...reportBody("rpc-draft-asked"), draft: true },
      writer,
    );
    expect(asked.status).toBe(200);
    expect(asked.json.statusReport).toBeUndefined();
    const id: string = asked.json.draft.id;
    expect(await reports()).toHaveLength(before + 1);

    const discarded = await rpc(DRAFT, "DiscardDraft", { id }, drafter);
    expect(discarded.status).toBe(200);
    expect(discarded.json.draft.status).toBe("DRAFT_STATUS_DISCARDED");
    expect((await rpc(DRAFT, "PublishDraft", { id }, writer)).status).toBe(400);
    expect(await reports()).toHaveLength(before + 1);
  });
});
