import { Code, ConnectError } from "@connectrpc/connect";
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

beforeEach(() => {
  verifyAccessToken.mockResolvedValue({
    grantId: 7,
    workspaceId: 12,
    userId: 34,
    scopes: ["incidents:read", "incidents:write"],
    mobile: true,
  });
});

describe("mobile OAuth grant transport boundary", () => {
  test("validateKey carries the verified mobile flag", async () => {
    const { result } = await validateKey(TOKEN);

    expect(result.valid).toBe(true);
    expect(result.mobile).toBe(true);
  });

  test.each(["/v1", "/mcp"])("%s rejects a mobile grant", async (path) => {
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

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "FORBIDDEN" });
  });

  test("/rpc rejects a mobile grant with permission denied", async () => {
    const next = vi.fn();
    const intercept = authInterceptor()(next);

    await expect(
      intercept({
        service: { typeName: "openstatus.example.v1.ExampleService" },
        header: new Headers({ authorization: `Bearer ${TOKEN}` }),
      } as never),
    ).rejects.toMatchObject({
      code: Code.PermissionDenied,
      message: expect.stringContaining("Mobile grants"),
    } satisfies Partial<ConnectError>);
    expect(next).not.toHaveBeenCalled();
  });
});
