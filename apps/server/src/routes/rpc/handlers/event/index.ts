import type { ServiceImpl } from "@connectrpc/connect";
import type { EventService } from "@openstatus/proto/event/v1";
import { NotFoundError } from "@openstatus/services";
import {
  getEvent,
  type ListEventsInput,
  listEvents,
} from "@openstatus/services/webhook";

import { toConnectError, toServiceCtx } from "../../adapter";
import { getRpcContext } from "../../interceptors";
import { parseId as parseRpcId } from "../../parse";
import { eventToProto } from "./converters";
import { eventNotFoundError, invalidIdError } from "./errors";

function parseId(field: string, value: string): number {
  return parseRpcId(value, () => invalidIdError(field, value));
}

// A string on the wire; the verb's schema rejects a type outside the catalog
// with InvalidArgument.
type EventType = ListEventsInput["type"];

export const eventServiceImpl: ServiceImpl<typeof EventService> = {
  async listEvents(req, ctx) {
    try {
      const page = await listEvents({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          type: req.type as EventType,
          cursor:
            req.cursor !== undefined
              ? parseId("cursor", req.cursor)
              : undefined,
          limit: req.limit,
        },
      });
      return {
        events: page.data.map(eventToProto),
        nextCursor:
          page.nextCursor !== null ? String(page.nextCursor) : undefined,
      };
    } catch (err) {
      toConnectError(err);
    }
  },

  async getEvent(req, ctx) {
    try {
      const row = await getEvent({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseId("id", req.id) },
      });
      return { event: eventToProto(row) };
    } catch (err) {
      if (err instanceof NotFoundError && err.entity === "event") {
        throw eventNotFoundError(req.id);
      }
      toConnectError(err);
    }
  },
};
