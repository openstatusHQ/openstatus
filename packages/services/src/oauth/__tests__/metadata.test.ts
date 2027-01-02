import { apiKeySettableScopes } from "@openstatus/db/src/schema/api-keys/constants";
import { describe, expect, test } from "vitest";

import {
  authorizationServerMetadata,
  mcpResource,
  protectedResourceMetadata,
  resolveOAuthIssuer,
  resourceMetadataUrl,
} from "../metadata";

const ISSUER = "https://api.example.test";

describe("oauth metadata", () => {
  test("authorization server document derives every endpoint from the issuer", () => {
    const doc = authorizationServerMetadata(ISSUER);
    expect(doc.issuer).toBe(ISSUER);
    for (const key of [
      "authorization_endpoint",
      "token_endpoint",
      "registration_endpoint",
      "revocation_endpoint",
    ] as const) {
      expect(doc[key].startsWith(`${ISSUER}/oauth/`)).toBe(true);
    }
    expect(doc.response_types_supported).toEqual(["code"]);
    expect(doc.grant_types_supported).toEqual([
      "authorization_code",
      "refresh_token",
    ]);
    expect(doc.code_challenge_methods_supported).toEqual(["S256"]);
    expect(doc.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(doc.scopes_supported).toEqual([...apiKeySettableScopes]);
    expect(doc.scopes_supported).toHaveLength(12);
    // RFC 9207: redirects carry `iss`, and the document says so.
    expect(doc.authorization_response_iss_parameter_supported).toBe(true);
  });

  test("issuer resolution is shared and exact", () => {
    expect(
      resolveOAuthIssuer({ OAUTH_ISSUER: "https://api.example.test/" }),
    ).toBe("https://api.example.test");
    expect(
      resolveOAuthIssuer({ OAUTH_ISSUER: "", NODE_ENV: "production" }),
    ).toBe("https://api.openstatus.dev");
    expect(resolveOAuthIssuer({})).toBe("http://localhost:3000");
    // The resolved issuer is the metadata issuer, byte for byte.
    const issuer = resolveOAuthIssuer({ OAUTH_ISSUER: ISSUER });
    expect(authorizationServerMetadata(issuer).issuer).toBe(issuer);
  });

  test("protected resource document names the MCP resource and the issuer", () => {
    const doc = protectedResourceMetadata(ISSUER);
    expect(doc.resource).toBe(`${ISSUER}/mcp`);
    expect(doc.authorization_servers).toEqual([ISSUER]);
    expect(doc.bearer_methods_supported).toEqual(["header"]);
    expect(doc.scopes_supported).toEqual(
      authorizationServerMetadata(ISSUER).scopes_supported,
    );
  });

  test("resource helpers agree with the documents", () => {
    expect(mcpResource(ISSUER)).toBe(
      protectedResourceMetadata(ISSUER).resource,
    );
    expect(resourceMetadataUrl(ISSUER)).toBe(
      `${ISSUER}/.well-known/oauth-protected-resource/mcp`,
    );
  });
});
