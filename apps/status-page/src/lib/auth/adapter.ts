import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { db } from "@openstatus/db";
import {
  verificationToken,
  viewer,
  viewerAccounts,
  viewerSession,
} from "@openstatus/db/src/schema";
import type { Adapter } from "next-auth/adapters";

export const adapter: Adapter = {
  ...DrizzleAdapter(db, {
    // @ts-expect-error the adapter types want text ids; ours are integers
    usersTable: viewer,
    // NOTE: only need accounts for external providers
    accountsTable: viewerAccounts,
    // @ts-expect-error the adapter types want text ids; ours are integers
    sessionsTable: viewerSession,
    verificationTokensTable: verificationToken,
  }),
};
