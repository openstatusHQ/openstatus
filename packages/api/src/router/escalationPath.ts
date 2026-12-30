import { Events } from "@openstatus/analytics";
import {
  createEscalationPath,
  createEscalationPathInputSchema,
  deleteEscalationPath,
  deleteEscalationPathInputSchema,
  getEscalationPath,
  getEscalationPathInputSchema,
  listEscalationPaths,
  updateEscalationPath,
  updateEscalationPathInputSchema,
} from "@openstatus/services/escalation";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const escalationPathRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listEscalationPaths({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  get: protectedProcedure
    .input(getEscalationPathInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await getEscalationPath({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreateEscalationPath })
    .input(createEscalationPathInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createEscalationPath({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateEscalationPath })
    .input(updateEscalationPathInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateEscalationPath({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeleteEscalationPath })
    .input(deleteEscalationPathInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteEscalationPath({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
