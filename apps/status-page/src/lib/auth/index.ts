import { touchViewer } from "@openstatus/services/viewer";
import type { DefaultSession } from "next-auth";
import NextAuth, { AuthError } from "next-auth";
import { headers } from "next/headers";

import { getValidCustomDomain } from "@/lib/domain";
import { getQueryClient, trpc } from "@/lib/trpc/server";

import { adapter } from "./adapter";
import { logger } from "./logger";
import { ResendProvider } from "./providers";
import { resolveRedirect } from "./redirect";

export type { DefaultSession };

export const { handlers, signIn, signOut, auth } = NextAuth({
  debug: process.env.NODE_ENV === "development",
  adapter,
  logger,
  providers: [ResendProvider],
  callbacks: {
    async signIn(params) {
      const _headers = await headers();
      const host = _headers.get("host");

      if (!host) throw new AuthError("No host found");

      const protocol = _headers.get("x-forwarded-proto") || "https";
      const req = new Request(`${protocol}://${host}`, {
        headers: new Headers(_headers),
      });
      const { prefix } = getValidCustomDomain(req);

      if (!prefix || !params.user.email) return false;

      const queryClient = getQueryClient();
      // NOTE: throws an error if the email domain is not allowed
      const query = await queryClient.fetchQuery(
        trpc.statusPage.validateEmailDomain.queryOptions({
          slug: prefix,
          email: params.user.email,
        }),
      );

      if (!query) return false;

      if (params.account?.provider === "resend") {
        // if the user is new, the id is the verification_token and not the viewer id, so we cannot update the viewer
        if (Number.isNaN(Number(params.user.id))) return true;
        await touchViewer({ input: { id: Number(params.user.id) } });

        return true;
      }

      return false;
    },
    redirect: async ({ url, baseUrl }) => {
      const _headers = await headers();
      const host = _headers.get("x-forwarded-host") ?? _headers.get("host");
      return resolveRedirect({ url, baseUrl, host });
    },
    async session(params) {
      return params.session;
    },
  },
});
