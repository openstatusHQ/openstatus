import { Events } from "@openstatus/analytics";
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
import { z } from "zod";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

// Only `create`, `rotateSecret` and `getSecret` return a signing secret.
function withoutSecrets(
  endpoint: PublicWebhookEndpoint & {
    secret: string;
    previousSecret: string | null;
  },
): PublicWebhookEndpoint {
  const {
    secret: _secret,
    previousSecret: _previousSecret,
    ...rest
  } = endpoint;
  return rest;
}

function secretsOf(endpoint: {
  secret: string;
  previousSecret: string | null;
  previousSecretExpiresAt: Date | null;
}) {
  return {
    secret: endpoint.secret,
    previousSecret: endpoint.previousSecret,
    previousSecretExpiresAt: endpoint.previousSecretExpiresAt,
  };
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
        return secretsOf(
          await getWebhookEndpoint({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreateWebhookEndpoint })
    .input(CreateWebhookEndpointInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateWebhookEndpoint })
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
    .meta({ track: Events.DeleteWebhookEndpoint })
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteWebhookEndpoint({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  rotateSecret: protectedProcedure
    .meta({ track: Events.RotateWebhookEndpointSecret })
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return secretsOf(
          await rotateWebhookEndpointSecret({ ctx: toServiceCtx(ctx), input }),
        );
      } catch (err) {
        toTRPCError(err);
      }
    }),

  sendTest: protectedProcedure
    .meta({ track: Events.SendWebhookTestEvent })
    .input(WebhookEndpointIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await sendWebhookTestEvent({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // The infinite query's page param is tRPC's `cursor`; here it is the offset.
  listDeliveries: protectedProcedure
    .input(
      ListWebhookDeliveriesInput.omit({ offset: true }).extend({
        cursor: z.number().int().min(0).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const { cursor, ...rest } = input;
        return await listWebhookDeliveries({
          ctx: toServiceCtx(ctx),
          input: { ...rest, offset: cursor },
        });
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
    .meta({ track: Events.ReplayWebhookDelivery })
    .input(WebhookDeliveryIdInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await replayWebhookDelivery({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
