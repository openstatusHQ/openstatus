import { Events } from "@openstatus/analytics";
import type { AlertSource } from "@openstatus/db/src/schema";
import {
  CreateAlertSourceInput,
  DeleteAlertSourceInput,
  GetAlertEventInput,
  GetAlertSourceInput,
  ListAlertEventsInput,
  ListAlertsInput,
  PreviewAlertSourceMappingInput,
  ReplayAlertEventInput,
  RotateAlertSourceTokenInput,
  UpdateAlertSourceInput,
  createAlertSource,
  deleteAlertSource,
  getAlertEvent,
  getAlertSource,
  listAlertEvents,
  listAlerts,
  listAlertSourcePresets,
  listAlertSources,
  previewAlertSourceMapping,
  replayAlertEvent,
  rotateAlertSourceToken,
  toPublicAlertSource,
  updateAlertSource,
} from "@openstatus/services/alert";

import { alertSourceIngestUrl } from "../lib/public-url";
import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

function ingestOf(source: AlertSource) {
  return {
    ingestUrl: alertSourceIngestUrl(source.kind, source.token),
    previousTokenExpiresAt: source.previousTokenExpiresAt,
  };
}

export const alertSourceRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listAlertSources({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  // Without the secrets: the detail page prefetches this into its HTML.
  get: protectedProcedure
    .input(GetAlertSourceInput)
    .query(async ({ ctx, input }) => {
      try {
        return toPublicAlertSource(
          await getAlertSource({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  getSecret: protectedProcedure
    .input(GetAlertSourceInput)
    .query(async ({ ctx, input }) => {
      try {
        return ingestOf(
          await getAlertSource({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // Fetched on reveal or copy only, so it is not cached with the URL.
  getSigningSecret: protectedProcedure
    .input(GetAlertSourceInput)
    .query(async ({ ctx, input }) => {
      try {
        const source = await getAlertSource({ ctx: toServiceCtx(ctx), input });
        return { secret: source.signingSecret };
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreateAlertSource, trackProps: ["kind"] })
    .input(CreateAlertSourceInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return toPublicAlertSource(
          await createAlertSource({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateAlertSource })
    .input(UpdateAlertSourceInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return toPublicAlertSource(
          await updateAlertSource({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeleteAlertSource })
    .input(DeleteAlertSourceInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteAlertSource({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  rotateToken: protectedProcedure
    .meta({ track: Events.RotateAlertSourceToken })
    .input(RotateAlertSourceTokenInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return ingestOf(
          await rotateAlertSourceToken({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  listPresets: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listAlertSourcePresets({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  // A mutation so a pasted sample (up to 256 KB) travels in the body, not the URL.
  previewMapping: protectedProcedure
    .meta({ track: false })
    .input(PreviewAlertSourceMappingInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await previewAlertSourceMapping({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // A source's latest 50 requests, rejected ones included; no bodies.
  listEvents: protectedProcedure
    .input(ListAlertEventsInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listAlertEvents({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // The workspace's latest alerts across its sources, or one source's.
  listAlerts: protectedProcedure
    .input(ListAlertsInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listAlerts({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  getEvent: protectedProcedure
    .input(GetAlertEventInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getAlertEvent({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  replayEvent: protectedProcedure
    .meta({ track: Events.ReplayAlertEvent })
    .input(ReplayAlertEventInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await replayAlertEvent({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
