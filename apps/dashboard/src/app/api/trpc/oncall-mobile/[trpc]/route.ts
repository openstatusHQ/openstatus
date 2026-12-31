import { createTRPCContext, onCallMobileAppRouter } from "@openstatus/api";
import { createTRPCOnError } from "@openstatus/api/src/trpc-errors";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { NextRequest } from "next/server";

// Runs on the Node.js runtime (Vercel Fluid compute), like the dashboard
// tRPC surface. Only the mobile router is mounted here, and no dashboard
// session is passed: `mobileProcedure` authenticates the OAuth bearer
// grant only — there is no cookie auth on this endpoint.
const handler = (req: NextRequest) =>
  fetchRequestHandler({
    endpoint: "/api/trpc/oncall-mobile",
    router: onCallMobileAppRouter,
    req: req,
    createContext: () => createTRPCContext({ req }),
    onError: createTRPCOnError("oncall-mobile"),
  });

export { handler as GET, handler as POST };
