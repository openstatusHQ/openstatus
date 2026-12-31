import {
  issuerFromEnv,
  onCallMobileResource,
} from "@openstatus/services/oauth";
import { describe, expect, test, vi } from "vitest";

const { verifyAccessToken } = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
}));

vi.mock("@openstatus/services/oauth", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@openstatus/services/oauth")>();
  return { ...original, verifyAccessToken };
});

import { validateKey } from "./auth";

/**
 * `validateKey` has three production branches (custom DB key, Unkey
 * verification and the dev fallback). Only the dev fallback is reachable
 * without database scaffolding here; the custom-key branch is exercised by
 * the route suites and the OAuth branch by mocking `verifyAccessToken`.
 */
describe("validateKey (dev fallback)", () => {
  test("returns scopes ['*'] so local dev mirrors super-admin", async () => {
    const { result, error } = await validateKey("anything");
    expect(error).toBeUndefined();
    expect(result.valid).toBe(true);
    expect(result.scopes).toEqual(["*"]);
  });

  test("uses the input string as both ownerId and keyId", async () => {
    const { result } = await validateKey("dev-key-42");
    expect(result.ownerId).toBe("dev-key-42");
    expect(result.keyId).toBe("dev-key-42");
    expect(result.authMethod).toBe("dev");
  });
});

describe("validateKey (oauth access tokens)", () => {
  test("rejects an unknown os_oat_ token before the dev fallback", async () => {
    verifyAccessToken.mockResolvedValue(null);
    const { result, error } = await validateKey("os_oat_not-a-real-token");
    expect(result.valid).toBe(false);
    expect(error?.message).toContain("access token");
  });

  test("rejects a token issued for the on-call mobile audience", async () => {
    verifyAccessToken.mockResolvedValue({
      grantId: 7,
      workspaceId: 12,
      userId: 34,
      scopes: ["incidents:read"],
      resource: onCallMobileResource(issuerFromEnv()),
    });
    const { result, error } = await validateKey("os_oat_mobile");
    expect(result.valid).toBe(false);
    expect(error?.message).toContain("Mobile grants");
  });

  test("accepts a token minted for another audience", async () => {
    verifyAccessToken.mockResolvedValue({
      grantId: 7,
      workspaceId: 12,
      userId: 34,
      scopes: ["read"],
      resource: `${issuerFromEnv()}/mcp`,
    });
    const { result, error } = await validateKey("os_oat_mcp");
    expect(error).toBeUndefined();
    expect(result.valid).toBe(true);
    expect(result.keyId).toBe("oat_7");
    expect(result.authMethod).toBe("oauth");
  });

  test("accepts a legacy token without an audience", async () => {
    verifyAccessToken.mockResolvedValue({
      grantId: 8,
      workspaceId: 12,
      userId: 34,
      scopes: ["read"],
      resource: null,
    });
    const { result, error } = await validateKey("os_oat_legacy");
    expect(error).toBeUndefined();
    expect(result.valid).toBe(true);
  });
});
