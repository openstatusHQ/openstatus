import { Code, ConnectError } from "@connectrpc/connect";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import {
  issuerFromEnv,
  onCallMobileResource,
} from "@openstatus/services/oauth";
import { Hono } from "hono";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { verifyAccessToken } = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock("@openstatus/services/oauth", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@openstatus/services/oauth")>();
  return { ...original, verifyAccessToken };
});

import { OpenStatusApiError } from "@/libs/errors";

import { authInterceptor } from "../../routes/rpc/interceptors/auth";
import { authMiddleware, validateKey } from "./auth";

const TOKEN = "os_oat_mobile-test";

/** A grant minted for the on-call mobile audience. */
const mobileGrant = {
  grantId: 7,
  workspaceId: 12,
  userId: 34,
  scopes: ["incidents:read", "incidents:write"],
  resource: onCallMobileResource(issuerFromEnv()),
};

beforeEach(() => {
  verifyAccessToken.mockReset();
});

describe("mobile OAuth grant transport boundary", () => {
  test("validateKey rejects a mobile-audience token", async () => {
    verifyAccessToken.mockResolvedValue(mobileGrant);
    const { result, error } = await validateKey(TOKEN);

    expect(result.valid).toBe(false);
    expect(error?.message).toContain("Mobile grants");
  });

  test.each(["/v1", "/mcp"])(
    "%s rejects a mobile-audience token",
    async (path) => {
      verifyAccessToken.mockResolvedValue(mobileGrant);
      const app = new Hono();
      app.use("*", authMiddleware);
      app.get(path, (c) => c.text("reached public handler"));
      app.onError((error, c) => {
        if (error instanceof OpenStatusApiError) {
          return c.json({ code: error.code }, error.status);
        }
        return c.text("unexpected error", 500);
      });

      const response = await app.request(path, {
        headers: { authorization: `Bearer ${TOKEN}` },
      });

      // Deny-by-default: validateKey treats the foreign audience as an auth
      // failure, so the client is told to re-authenticate (RFC 6750).
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ code: "UNAUTHORIZED" });
    },
  );

  test("/rpc rejects a mobile-audience token as unauthenticated", async () => {
    verifyAccessToken.mockResolvedValue(mobileGrant);
    const next = vi.fn();
    const intercept = authInterceptor()(next);

    await expect(
      intercept({
        service: { typeName: "openstatus.example.v1.ExampleService" },
        header: new Headers({ authorization: `Bearer ${TOKEN}` }),
      } as never),
    ).rejects.toMatchObject({
      code: Code.Unauthenticated,
      message: expect.stringContaining("Mobile grants"),
    } satisfies Partial<ConnectError>);
    expect(next).not.toHaveBeenCalled();
  });

  test("a token minted for another audience still authenticates everywhere", async () => {
    const fixture = await createTestWorkspace({ plan: "team" });
    verifyAccessToken.mockResolvedValue({
      ...mobileGrant,
      workspaceId: Number(fixture.workspace.id),
      resource: `${issuerFromEnv()}/mcp`,
    });
    const { result, error } = await validateKey(TOKEN);
    expect(error).toBeUndefined();
    expect(result.valid).toBe(true);
    expect(result.keyId).toBe("oat_7");

    const app = new Hono<{ Variables: { event: Record<string, unknown> } }>();
    // analytics middleware seeds `event` upstream of auth in the real app
    app.use(async (c, next) => {
      c.set("event", {});
      await next();
    });
    app.use("*", authMiddleware);
    app.get("/v1", (c) => c.text("reached public handler"));
    const response = await app.request("/v1", {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("reached public handler");
  });

  test("a legacy grant without an audience still authenticates", async () => {
    verifyAccessToken.mockResolvedValue({ ...mobileGrant, resource: null });
    const { result, error } = await validateKey(TOKEN);
    expect(error).toBeUndefined();
    expect(result.valid).toBe(true);
  });
});
