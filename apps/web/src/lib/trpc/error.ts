import { TRPCError } from "@trpc/server";

/** A NOT_FOUND from a server-side fetch (`TRPCError`). */
export function isNotFound(error: unknown) {
  return error instanceof TRPCError && error.code === "NOT_FOUND";
}
