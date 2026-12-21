import { Events } from "@openstatus/analytics";
import {
  CreateEnvironmentVariableInput,
  DeleteEnvironmentVariableInput,
  UpdateEnvironmentVariableInput,
  createEnvironmentVariable,
  deleteEnvironmentVariable,
  listEnvironmentVariables,
  updateEnvironmentVariable,
} from "@openstatus/services/environment-variable";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const environmentVariableRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listEnvironmentVariables({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  create: protectedProcedure
    .meta({ track: Events.CreateEnvironmentVariable, trackProps: ["key"] })
    .input(CreateEnvironmentVariableInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createEnvironmentVariable({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateEnvironmentVariable, trackProps: ["key"] })
    .input(UpdateEnvironmentVariableInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateEnvironmentVariable({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeleteEnvironmentVariable, trackProps: ["key"] })
    .input(DeleteEnvironmentVariableInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteEnvironmentVariable({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
