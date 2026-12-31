import { db, eq } from "@openstatus/db";
import {
  notification,
  oauthClient,
  oauthGrant,
  privateLocation,
  type Scope,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { app } from "@/index";

const WEBHOOK_URL = "https://discord.com/api/webhooks/read-scope-test";

type Auth = Record<string, string>;

let workspaceId: number;
let userId: number;
let notificationId: number;
let locationId: number;
let readAuth: Auth;
let writeAuth: Auth;
const clientId = `read-scope-secrets-${crypto.randomUUID()}`;

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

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

async function rpc(path: string, id: number, auth: Auth) {
  const res = await app.request(`/rpc/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ id: String(id) }),
  });
  expect(res.status).toBe(200);
  return res.json();
}

async function v1(path: string, auth: Auth) {
  const res = await app.request(path, { headers: auth });
  expect(res.status).toBe(200);
  return res.json();
}

beforeAll(async () => {
  const fixture = await createTestWorkspace({ plan: "team" });
  workspaceId = fixture.workspace.id;
  userId = fixture.user.id;

  await db
    .insert(oauthClient)
    .values({ clientId, redirectUris: ["http://localhost/callback"] });
  readAuth = await tokenWith(["read"]);
  writeAuth = await tokenWith(["write"]);

  const channel = await db
    .insert(notification)
    .values({
      workspaceId,
      name: "read-scope-secrets",
      provider: "discord",
      data: JSON.stringify({ discord: WEBHOOK_URL }),
    })
    .returning()
    .get();
  notificationId = channel.id;

  const location = await db
    .insert(privateLocation)
    .values({
      workspaceId,
      name: "read-scope-secrets",
      token: `token-${crypto.randomUUID()}`,
    })
    .returning()
    .get();
  locationId = location.id;
});

afterAll(async () => {
  await db.delete(notification).where(eq(notification.id, notificationId));
  await db.delete(privateLocation).where(eq(privateLocation.id, locationId));
  await db.delete(oauthGrant).where(eq(oauthGrant.clientId, clientId));
  await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
});

describe("GetNotification", () => {
  const PATH = "openstatus.notification.v1.NotificationService/GetNotification";

  test("leaves out the channel config for a read scope", async () => {
    const body = await rpc(PATH, notificationId, readAuth);

    expect(body.notification.name).toBe("read-scope-secrets");
    expect(body.notification.data).toBeUndefined();
  });

  test("returns the channel config for a write scope", async () => {
    const body = await rpc(PATH, notificationId, writeAuth);

    expect(body.notification.data.discord.webhookUrl).toBe(WEBHOOK_URL);
  });
});

describe("GetPrivateLocation", () => {
  const PATH =
    "openstatus.private_location.v1.PrivateLocationService/GetPrivateLocation";

  test("leaves out the agent token for a read scope", async () => {
    const body = await rpc(PATH, locationId, readAuth);

    expect(body.privateLocation.name).toBe("read-scope-secrets");
    expect(body.privateLocation.token ?? "").toBe("");
  });

  test("returns the agent token for a write scope", async () => {
    const body = await rpc(PATH, locationId, writeAuth);

    expect(body.privateLocation.token).toMatch(/^token-/);
  });
});

describe("v1 notification reads", () => {
  test("return an empty payload for a read scope", async () => {
    const one = await v1(`/v1/notification/${notificationId}`, readAuth);
    const all = await v1("/v1/notification", readAuth);

    expect(one.payload).toEqual({});
    expect(all).toHaveLength(1);
    expect(all[0].payload).toEqual({});
  });

  test("return the payload for a write scope", async () => {
    const one = await v1(`/v1/notification/${notificationId}`, writeAuth);
    const all = await v1("/v1/notification", writeAuth);

    expect(one.payload).toEqual({ discord: WEBHOOK_URL });
    expect(all[0].payload).toEqual({ discord: WEBHOOK_URL });
  });
});
