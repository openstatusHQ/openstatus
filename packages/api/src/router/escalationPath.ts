import { Events } from "@openstatus/analytics";
import {
  createEscalationPath,
  createEscalationPathInputSchema,
  deleteEscalationPath,
  deleteEscalationPathInputSchema,
  getEscalationPath,
  getEscalationPathInputSchema,
  listEscalationPaths,
  listEscalationRuns,
  listEscalationRunsInputSchema,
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

  // The latest runs as a list shows them: without the definition snapshot,
  // the payload and the engine's state, which only a run's own page needs.
  listRuns: protectedProcedure
    .input(listEscalationRunsInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        // The service pages; the router's contract is a flat run list
        // (the dashboard renders one bounded page, no offset paging yet).
        const { data: runs } = await listEscalationRuns({
          ctx: toServiceCtx(ctx),
          input,
        });
        return runs.map((run) => ({
          id: run.id,
          pathId: run.pathId,
          alertId: run.alertId,
          title: run.title,
          severity: run.severity,
          status: run.status,
          lastError: run.lastError,
          createdAt: run.createdAt,
          acknowledgedAt: run.acknowledgedAt,
          resolvedAt: run.resolvedAt,
          canceledAt: run.canceledAt,
          completedAt: run.completedAt,
        }));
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
