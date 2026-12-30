import { onCallMobileV1Router } from "./router/onCallMobileV1";
import { createTRPCRouter } from "./trpc";

/**
 * The only procedures the on-call mobile app serves over HTTP.
 * Deliberately NOT merged into `appRouter`: mobile grants must never
 * reach dashboard procedures, and dashboard sessions must never reach
 * these (they require a mobile OAuth grant — see `mobileProcedure`).
 */
export const onCallMobileAppRouter = createTRPCRouter({
  onCallMobileV1: onCallMobileV1Router,
});
export type OnCallMobileAppRouter = typeof onCallMobileAppRouter;
