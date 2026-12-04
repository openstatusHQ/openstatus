import { Events } from "@openstatus/analytics";
import {
  CreateSlaPolicyInput,
  DeleteSlaPolicyInput,
  GetSlaPolicyInput,
  UpdateSlaPolicyInput,
  createSlaPolicy,
  deleteSlaPolicy,
  getSlaPolicy,
  listSlaPolicies,
  updateSlaPolicy,
} from "@openstatus/services/sla-policy";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const slaPolicyRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listSlaPolicies({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  get: protectedProcedure
    .input(GetSlaPolicyInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getSlaPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreateSlaPolicy, trackProps: ["type"] })
    .input(CreateSlaPolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createSlaPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateSlaPolicy })
    .input(UpdateSlaPolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateSlaPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeleteSlaPolicy })
    .input(DeleteSlaPolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteSlaPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
