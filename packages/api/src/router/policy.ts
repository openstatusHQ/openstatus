import { Events } from "@openstatus/analytics";
import {
  CreatePolicyInput,
  DeletePolicyInput,
  GetPolicyInput,
  UpdatePolicyInput,
  createPolicy,
  deletePolicy,
  getPolicy,
  listPolicies,
  updatePolicy,
} from "@openstatus/services/policy";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const policyRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listPolicies({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  get: protectedProcedure
    .input(GetPolicyInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreatePolicy, trackProps: ["type"] })
    .input(CreatePolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createPolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdatePolicy })
    .input(UpdatePolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updatePolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeletePolicy })
    .input(DeletePolicyInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deletePolicy({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
