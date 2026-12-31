import { onCallMobileRouter } from "./router/oncall-mobile";
import { createTRPCRouter } from "./trpc";

/**
 * The only procedures the on-call mobile app serves over HTTP.
 * Deliberately NOT merged into `appRouter`: mobile grants must never
 * reach dashboard procedures, and dashboard sessions must never reach
 * these (they require a mobile OAuth grant — see `mobileProcedure`).
 */
export const onCallMobileAppRouter = createTRPCRouter({
  onCallMobile: onCallMobileRouter,
});
export type OnCallMobileAppRouter = typeof onCallMobileAppRouter;
