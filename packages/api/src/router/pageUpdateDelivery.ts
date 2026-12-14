import {
  ListPageUpdateDeliveriesInput,
  ListPageUpdateFailuresInput,
  listPageUpdateDeliveries,
  listPageUpdateFailures,
} from "@openstatus/services/page-update/delivery-status";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

// Reads only: database rows, nothing that needs the Node runtime (unlike the
// dispatch in `subscriber-notification.ts`). Both routers are served from the
// same endpoint today, so this sits with the other dashboard reads.
export const pageUpdateDeliveryRouter = createTRPCRouter({
  /** Every update of one timeline at once, keyed by update id. */
  list: protectedProcedure
    .input(ListPageUpdateDeliveriesInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listPageUpdateDeliveries({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  failures: protectedProcedure
    .input(ListPageUpdateFailuresInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listPageUpdateFailures({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
