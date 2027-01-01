import { Events } from "@openstatus/analytics";
import {
  DiscardDraftInput,
  GetDraftInput,
  ListDraftsInput,
  PublishDraftInput,
  UpdateDraftInput,
  discardDraft,
  getDraft,
  listDrafts,
  publishDraft,
  updateDraft,
} from "@openstatus/services/draft";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

/**
 * Drafts: changes to status reports and maintenances stored for review
 * (docs/DRAFTS.md). A draft is created by the mutation that would have made
 * the change, called with `draft: true`, never here.
 */
export const draftRouter = createTRPCRouter({
  list: protectedProcedure
    .input(ListDraftsInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listDrafts({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  /** How many drafts wait for a person, for the navigation. Expired ones do not. */
  pendingCount: protectedProcedure.query(async ({ ctx }) => {
    try {
      const { items } = await listDrafts({
        ctx: toServiceCtx(ctx),
        input: { statuses: ["pending"], limit: 200, offset: 0 },
      });
      return items.filter((draft) => !draft.expired).length;
    } catch (err) {
      toTRPCError(err);
    }
  }),

  get: protectedProcedure.input(GetDraftInput).query(async ({ ctx, input }) => {
    try {
      return await getDraft({ ctx: toServiceCtx(ctx), input });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  update: protectedProcedure
    .meta({ track: Events.UpdateDraft })
    .input(UpdateDraftInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateDraft({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  discard: protectedProcedure
    .meta({ track: Events.DiscardDraft })
    .input(DiscardDraftInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await discardDraft({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  /**
   * Publish as the signed-in person. `notify` is their choice and replaces
   * the drafter's suggestion.
   */
  publish: protectedProcedure
    .meta({ track: Events.PublishDraft })
    .input(PublishDraftInput)
    .mutation(async ({ ctx, input }) => {
      try {
        const published = await publishDraft({
          ctx: toServiceCtx(ctx),
          input,
        });
        return {
          draft: published.draft,
          notified: published.notified,
        };
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
