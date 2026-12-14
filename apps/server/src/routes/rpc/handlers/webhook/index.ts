import type { ServiceImpl } from "@connectrpc/connect";
import type { WebhookService } from "@openstatus/proto/webhook/v1";
import { NotFoundError } from "@openstatus/services";
import {
  type CreateWebhookEndpointInput,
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

import { toConnectError, toServiceCtx } from "../../adapter";
import { getRpcContext } from "../../interceptors";
import { parseId as parseRpcId } from "../../parse";
import { eventToProto } from "../event/converters";
import {
  protoEndpointStatusToDb,
  webhookDeliveryToProto,
  webhookEndpointToProto,
  webhookEndpointWithSecretToProto,
} from "./converters";
import {
  conflictingFieldsError,
  invalidIdError,
  webhookDeliveryNotFoundError,
  webhookEndpointNotFoundError,
} from "./errors";

function parseId(field: string, value: string): number {
  return parseRpcId(value, () => invalidIdError(field, value));
}

// Event types are strings on the wire; the verb's schema rejects any outside
// the catalog with InvalidArgument.
type EventTypes = CreateWebhookEndpointInput["eventTypes"];

/** Missing endpoints and deliveries carry their structured reason. */
function toWebhookError(
  err: unknown,
  ids: { endpointId?: string; deliveryId?: string },
): never {
  if (err instanceof NotFoundError) {
    if (err.entity === "webhook_endpoint" && ids.endpointId !== undefined) {
      throw webhookEndpointNotFoundError(ids.endpointId);
    }
    if (err.entity === "webhook_delivery" && ids.deliveryId !== undefined) {
      throw webhookDeliveryNotFoundError(ids.deliveryId);
    }
  }
  toConnectError(err);
}

export const webhookServiceImpl: ServiceImpl<typeof WebhookService> = {
  async createWebhookEndpoint(req, ctx) {
    try {
      const row = await createWebhookEndpoint({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          url: req.url,
          description: req.description,
          eventTypes: req.eventTypes as EventTypes,
        },
      });
      return { endpoint: webhookEndpointWithSecretToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async getWebhookEndpoint(req, ctx) {
    try {
      const row = await getWebhookEndpoint({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return { endpoint: webhookEndpointWithSecretToProto(row) };
    } catch (err) {
      toWebhookError(err, { endpointId: req.id });
    }
  },

  async listWebhookEndpoints(_req, ctx) {
    try {
      const rows = await listWebhookEndpoints({
        ctx: toServiceCtx(getRpcContext(ctx)),
      });
      return { endpoints: rows.map(webhookEndpointToProto) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async updateWebhookEndpoint(req, ctx) {
    try {
      if (req.description !== undefined && req.clearDescription) {
        throw conflictingFieldsError("description", "clear_description");
      }
      const row = await updateWebhookEndpoint({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          id: parseId("id", req.id),
          url: req.url,
          description: req.clearDescription ? null : req.description,
          eventTypes:
            req.eventTypes.length > 0
              ? (req.eventTypes as EventTypes)
              : undefined,
          status:
            req.status !== undefined
              ? protoEndpointStatusToDb(req.status)
              : undefined,
        },
      });
      return { endpoint: webhookEndpointToProto(row) };
    } catch (err) {
      toWebhookError(err, { endpointId: req.id });
    }
  },

  async deleteWebhookEndpoint(req, ctx) {
    try {
      await deleteWebhookEndpoint({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return { success: true };
    } catch (err) {
      toWebhookError(err, { endpointId: req.id });
    }
  },

  async rotateWebhookEndpointSecret(req, ctx) {
    try {
      const row = await rotateWebhookEndpointSecret({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return { endpoint: webhookEndpointWithSecretToProto(row) };
    } catch (err) {
      toWebhookError(err, { endpointId: req.id });
    }
  },

  async sendWebhookTestEvent(req, ctx) {
    try {
      const sent = await sendWebhookTestEvent({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return {
        event: eventToProto(sent.event),
        delivery: webhookDeliveryToProto(sent.delivery, sent.event.type),
      };
    } catch (err) {
      toWebhookError(err, { endpointId: req.id });
    }
  },

  async listWebhookDeliveries(req, ctx) {
    try {
      const page = await listWebhookDeliveries({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          endpointId: parseId("endpoint_id", req.endpointId),
          cursor:
            req.cursor !== undefined
              ? parseId("cursor", req.cursor)
              : undefined,
          limit: req.limit,
        },
      });
      return {
        deliveries: page.data.map((row) =>
          webhookDeliveryToProto(row, row.eventType),
        ),
        nextCursor:
          page.nextCursor !== null ? String(page.nextCursor) : undefined,
      };
    } catch (err) {
      toWebhookError(err, { endpointId: req.endpointId });
    }
  },

  async getWebhookDelivery(req, ctx) {
    try {
      const detail = await getWebhookDelivery({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return {
        delivery: webhookDeliveryToProto(detail.delivery, detail.event.type),
        event: eventToProto(detail.event),
        payload: detail.payload,
      };
    } catch (err) {
      toWebhookError(err, { deliveryId: req.id });
    }
  },

  async replayWebhookDelivery(req, ctx) {
    try {
      const rpcCtx = getRpcContext(ctx);
      const deliveryId = parseId("id", req.id);
      const replay = await replayWebhookDelivery({
        ctx: toServiceCtx(rpcCtx),
        input: { id: deliveryId },
      });
      // the replay sends the original's event, whose type the row lacks
      const detail = await getWebhookDelivery({
        ctx: toServiceCtx(rpcCtx),
        input: { id: replay.id },
      });
      return {
        delivery: webhookDeliveryToProto(replay, detail.event.type),
      };
    } catch (err) {
      toWebhookError(err, { deliveryId: req.id });
    }
  },
};
