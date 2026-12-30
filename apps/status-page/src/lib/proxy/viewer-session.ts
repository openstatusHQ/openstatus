import type { NextRequest } from "next/server";

import type { auth } from "@/lib/auth";

export type ViewerSession = {
  email: string | null | undefined;
  /** Session cookies Auth.js refreshed, to append to the real response. */
  setCookies: string[];
};

/**
 * The viewer's session email for the proxy. Only an email-domain page reads
 * the session, so only it pays for the lookup.
 */
export async function viewerSession(
  readSession: typeof auth,
  req: NextRequest,
  accessType: string,
): Promise<ViewerSession> {
  if (accessType !== "email-domain") {
    return { email: undefined, setCookies: [] };
  }
  let email: string | null | undefined;
  const sessionResponse = await readSession((authReq) => {
    email = authReq.auth?.user?.email;
  })(req, { params: Promise.resolve({}) });
  return { email, setCookies: sessionResponse?.headers.getSetCookie() ?? [] };
}
