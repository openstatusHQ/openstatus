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
  type PublicWebhookEndpoint,
  updateWebhookEndpoint,
} from "@openstatus/services/webhook";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

// Only `create`, `rotateSecret` and `getSecret` return a signing secret.
function withoutSecrets(
  endpoint: PublicWebhookEndpoint & {
    secret: string;
    previousSecret: string | null;
  },
): PublicWebhookEndpoint {
  const { secret: _secret, previousSecret: _previousSecret, ...rest } = endpoint;
  return rest;
}

export const webhookEndpointRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    try {
      return await listWebhookEndpoints({ ctx: toServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  // Without the secrets: the detail page prefetches this into its HTML.
  get: protectedProcedure
    .input(WebhookEndpointIdInput)
    .query(async ({ ctx, input }) => {
      try {
        return withoutSecrets(
          await getWebhookEndpoint({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // Fetched on reveal or copy only, never prefetched.
  getSecret: protectedProcedure
    .input(WebhookEndpointIdInput)
    .query(async ({ ctx, input }) => {
      try {
        const endpoint = await getWebhookEndpoint({
          ctx: toServiceCtx(ctx),
          input,
        });
        return {
          secret: endpoint.secret,
          previousSecret: endpoint.previousSecret,
          previousSecretExpiresAt: endpoint.previousSecretExpiresAt,
        };
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: false })
    .input(CreateWebhookEndpointInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: false })
    .input(UpdateWebhookEndpointInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return withoutSecrets(
          await updateWebhookEndpoint({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: false })
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  rotateSecret: protectedProcedure
    .meta({ track: false })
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
    .meta({ track: false })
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
    .meta({ track: false })
    .input(WebhookDeliveryIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await replayWebhookDelivery({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
