import {
  CreateWebhookEndpointInput,
  ListWebhookDeliveriesInput,
  UpdateWebhookEndpointInput,
  WebhookDeliveryIdInput,
  WebhookEndpointIdInput,
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookDelivery,
  getWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  replayWebhookDelivery,
  rotateWebhookEndpointSecret,
  sendWebhookTestEvent,
  updateWebhookEndpoint,
} from "@openstatus/services/webhook";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const webhookEndpointRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listWebhookEndpoints({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  // Includes the signing secrets, for the detail page's reveal.
  get: protectedProcedure
    .input(WebhookEndpointIdInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .input(CreateWebhookEndpointInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .input(UpdateWebhookEndpointInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  rotateSecret: protectedProcedure
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await rotateWebhookEndpointSecret({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  sendTest: protectedProcedure
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await sendWebhookTestEvent({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // `cursor` is the infinite query's page param: the previous `nextCursor`.
  listDeliveries: protectedProcedure
    .input(ListWebhookDeliveriesInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listWebhookDeliveries({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  getDelivery: protectedProcedure
    .input(WebhookDeliveryIdInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getWebhookDelivery({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  replay: protectedProcedure
    .input(WebhookDeliveryIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await replayWebhookDelivery({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
