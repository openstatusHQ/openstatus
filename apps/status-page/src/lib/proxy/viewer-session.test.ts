import type { NextRequest } from "next/server";
import { describe, expect, test, vi } from "vitest";

import type { auth } from "@/lib/auth";

import { viewerSession } from "./viewer-session";

const req = {} as NextRequest;

// Stands in for the Auth.js wrapper: runs the handler with a session, then
// returns a response carrying the cookies it refreshed.
function fakeAuth(email: string | null, cookies: string[] = []) {
  const wrapper = vi.fn((handler: (r: unknown) => void) => async () => {
    handler({ auth: email ? { user: { email } } : null });
    const headers = new Headers();
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return new Response(null, { headers });
  });
  return { wrapper, readSession: wrapper as unknown as typeof auth };
}

describe("viewerSession", () => {
  test.each(["public", "password", "ip-restriction"])(
    "a %s page never reads the session",
    async (accessType) => {
      const { wrapper, readSession } = fakeAuth("a@acme.com");
      expect(await viewerSession(readSession, req, accessType)).toEqual({
        email: undefined,
        setCookies: [],
      });
      expect(wrapper).not.toHaveBeenCalled();
    },
  );

  test("an email-domain page gets the email and the refreshed cookies", async () => {
    const { readSession } = fakeAuth("a@acme.com", ["s=1; Path=/", "t=2"]);
    expect(await viewerSession(readSession, req, "email-domain")).toEqual({
      email: "a@acme.com",
      setCookies: ["s=1; Path=/", "t=2"],
    });
  });

  test("an email-domain page without a session has no email", async () => {
    const { readSession } = fakeAuth(null);
    expect(await viewerSession(readSession, req, "email-domain")).toEqual({
      email: undefined,
      setCookies: [],
    });
  });
});
