import {
  type DescMessage,
  fromJson,
  type JsonObject,
  type JsonValue,
  type MessageShape,
} from "@bufbuild/protobuf";
import { db, eq, inArray } from "@openstatus/db";
import {
  environmentVariable,
  oauthClient,
  oauthGrant,
  type Scope,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import {
  CreateEnvironmentVariableResponseSchema,
  DeleteEnvironmentVariableResponseSchema,
  GetEnvironmentVariableResponseSchema,
  ListEnvironmentVariablesResponseSchema,
  UpdateEnvironmentVariableResponseSchema,
} from "@openstatus/proto/environment_variable/v1";
import { clearAuditLogFor } from "@openstatus/services/test/helpers";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { app } from "../../../../../index";

const SERVICE = "openstatus.environment_variable.v1.EnvironmentVariableService";

type Auth = Record<string, string>;

function post(method: string, body: JsonObject, headers: Auth) {
  return app.request(`/rpc/${SERVICE}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function rpc<T extends DescMessage>(
  schema: T,
  method: string,
  body: JsonObject,
  headers: Auth,
): Promise<MessageShape<T>> {
  const res = await post(method, body, headers);
  const json: JsonValue = await res.json();
  if (res.status !== 200) {
    throw new Error(`${method} → ${res.status} ${JSON.stringify(json)}`);
  }
  return fromJson(schema, json);
}

async function rpcError(
  method: string,
  body: JsonObject,
  headers: Auth,
): Promise<{ status: number; code: string }> {
  const res = await post(method, body, headers);
  const json: { code?: string } = await res.json();
  return { status: res.status, code: json.code ?? "" };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

let workspaceId: number;
let otherWorkspaceId: number;
let userId: number;
let clientId: string;
let key: Auth;
let otherKey: Auth;
const variableIds = new Set<number>();

async function trackIds() {
  const rows = await db
    .select({ id: environmentVariable.id })
    .from(environmentVariable)
    .where(
      inArray(environmentVariable.workspaceId, [workspaceId, otherWorkspaceId]),
    )
    .all();
  for (const row of rows) variableIds.add(row.id);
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

beforeAll(async () => {
  const fixture = await createTestWorkspace({ plan: "team" });
  workspaceId = fixture.workspace.id;
  userId = fixture.user.id;
  otherWorkspaceId = (await createTestWorkspace({ plan: "team" })).workspace.id;
  key = { "x-openstatus-key": String(workspaceId) };
  otherKey = { "x-openstatus-key": String(otherWorkspaceId) };
  clientId = `rpc-environment-variable-${workspaceId}`;
  await db.insert(oauthClient).values({
    clientId,
    redirectUris: ["http://localhost/callback"],
  });
});

afterAll(async () => {
  await trackIds();
  await db
    .delete(environmentVariable)
    .where(
      inArray(environmentVariable.workspaceId, [workspaceId, otherWorkspaceId]),
    );
  await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
  // audit rows outlive the variable and would be inherited by a recycled id
  await clearAuditLogFor({
    entityType: "environment_variable",
    entityIds: [...variableIds],
  });
});

describe("EnvironmentVariableService", () => {
  test("creates, updates, reads, lists and deletes a variable", async () => {
    const created = await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: "API_TOKEN", value: "Bearer one" },
      key,
    );
    await trackIds();
    expect(created.environmentVariable?.key).toBe("API_TOKEN");
    expect(created.environmentVariable?.value).toBe("Bearer one");

    const updated = await rpc(
      UpdateEnvironmentVariableResponseSchema,
      "UpdateEnvironmentVariable",
      { key: "API_TOKEN", value: "Bearer two" },
      key,
    );
    expect(updated.environmentVariable?.value).toBe("Bearer two");
    expect(updated.environmentVariable?.createdAt).toBe(
      created.environmentVariable?.createdAt,
    );

    const got = await rpc(
      GetEnvironmentVariableResponseSchema,
      "GetEnvironmentVariable",
      { key: "API_TOKEN" },
      key,
    );
    expect(got.environmentVariable?.value).toBe("Bearer two");

    await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: "BASE_URL", value: "https://api.example.com" },
      key,
    );
    await trackIds();
    const listed = await rpc(
      ListEnvironmentVariablesResponseSchema,
      "ListEnvironmentVariables",
      {},
      key,
    );
    expect(
      (listed.environmentVariables ?? []).map((v) => [v.key, v.value]),
    ).toEqual([
      ["API_TOKEN", "Bearer two"],
      ["BASE_URL", "https://api.example.com"],
    ]);

    for (const k of ["API_TOKEN", "BASE_URL"]) {
      const deleted = await rpc(
        DeleteEnvironmentVariableResponseSchema,
        "DeleteEnvironmentVariable",
        { key: k },
        key,
      );
      expect(deleted.success).toBe(true);
    }
    expect(
      await rpcError("GetEnvironmentVariable", { key: "API_TOKEN" }, key),
    ).toEqual({ status: 404, code: "not_found" });
  });

  test("keys are case-sensitive and a taken key is refused", async () => {
    await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: "HOST", value: "a.example.com" },
      key,
    );
    await trackIds();
    expect(
      await rpcError(
        "CreateEnvironmentVariable",
        { key: "HOST", value: "b.example.com" },
        key,
      ),
    ).toEqual({ status: 400, code: "failed_precondition" });

    const lower = await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: "host", value: "c.example.com" },
      key,
    );
    await trackIds();
    expect(lower.environmentVariable?.value).toBe("c.example.com");

    const got = await rpc(
      GetEnvironmentVariableResponseSchema,
      "GetEnvironmentVariable",
      { key: "HOST" },
      key,
    );
    expect(got.environmentVariable?.value).toBe("a.example.com");
  });

  test("an update or delete of a missing key is not found", async () => {
    expect(
      await rpcError(
        "UpdateEnvironmentVariable",
        { key: "MISSING", value: "x" },
        key,
      ),
    ).toEqual({ status: 404, code: "not_found" });
    expect(
      await rpcError("DeleteEnvironmentVariable", { key: "MISSING" }, key),
    ).toEqual({ status: 404, code: "not_found" });
  });

  test("a variable is not visible from another workspace", async () => {
    await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: "PRIVATE_TOKEN", value: "secret" },
      key,
    );
    await trackIds();
    expect(
      await rpcError(
        "GetEnvironmentVariable",
        { key: "PRIVATE_TOKEN" },
        otherKey,
      ),
    ).toEqual({ status: 404, code: "not_found" });
    const listed = await rpc(
      ListEnvironmentVariablesResponseSchema,
      "ListEnvironmentVariables",
      {},
      otherKey,
    );
    expect(listed.environmentVariables ?? []).toEqual([]);
    expect(
      await rpcError(
        "UpdateEnvironmentVariable",
        { key: "PRIVATE_TOKEN", value: "stolen" },
        otherKey,
      ),
    ).toEqual({ status: 404, code: "not_found" });
    expect(
      await rpcError(
        "DeleteEnvironmentVariable",
        { key: "PRIVATE_TOKEN" },
        otherKey,
      ),
    ).toEqual({ status: 404, code: "not_found" });

    const got = await rpc(
      GetEnvironmentVariableResponseSchema,
      "GetEnvironmentVariable",
      { key: "PRIVATE_TOKEN" },
      key,
    );
    expect(got.environmentVariable?.value).toBe("secret");
  });

  test("rejects a malformed key, an empty value and an oversize value", async () => {
    for (const bad of ["", "1ABC", "API-TOKEN", "A B", "X".repeat(65)]) {
      expect(
        (
          await rpcError(
            "CreateEnvironmentVariable",
            { key: bad, value: "x" },
            key,
          )
        ).code,
      ).toBe("invalid_argument");
    }
    expect(
      (await rpcError("GetEnvironmentVariable", { key: "bad-key" }, key)).code,
    ).toBe("invalid_argument");
    expect(
      (
        await rpcError(
          "CreateEnvironmentVariable",
          { key: "EMPTY", value: "" },
          key,
        )
      ).code,
    ).toBe("invalid_argument");
    expect(
      (
        await rpcError(
          "CreateEnvironmentVariable",
          { key: "BIG", value: "x".repeat(8193) },
          key,
        )
      ).code,
    ).toBe("invalid_argument");
    expect(
      (
        await rpcError(
          "UpdateEnvironmentVariable",
          { key: "HOST", value: "" },
          key,
        )
      ).code,
    ).toBe("invalid_argument");

    const max = await rpc(
      CreateEnvironmentVariableResponseSchema,
      "CreateEnvironmentVariable",
      { key: `_${"a".repeat(63)}`, value: "x".repeat(8192) },
      key,
    );
    await trackIds();
    expect(max.environmentVariable?.value).toHaveLength(8192);
  });

  test("a read key lists but cannot write; another group's key cannot read", async () => {
    const readKey = await tokenWith(["monitors:read"]);
    const listed = await rpc(
      ListEnvironmentVariablesResponseSchema,
      "ListEnvironmentVariables",
      {},
      readKey,
    );
    expect(listed.environmentVariables).toBeDefined();
    expect(
      (
        await rpcError(
          "CreateEnvironmentVariable",
          { key: "READ_ONLY", value: "x" },
          readKey,
        )
      ).code,
    ).toBe("permission_denied");

    const incidentsKey = await tokenWith(["incidents:write"]);
    expect(
      (await rpcError("ListEnvironmentVariables", {}, incidentsKey)).code,
    ).toBe("permission_denied");
  });

  test("requires credentials", async () => {
    expect((await rpcError("ListEnvironmentVariables", {}, {})).code).toBe(
      "unauthenticated",
    );
  });
});
