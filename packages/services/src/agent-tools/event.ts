import {
  EVENT_RETENTION_DAYS,
  TEST_EVENT_TYPE,
  webhookEventTypeSchema,
  webhookEventTypes,
  webhookEvents,
} from "@openstatus/webhook";
import { z } from "zod";

import type { EventRecord } from "../types";
import { getEvent, listEvents } from "../webhook";
import type { AgentTool } from "./types";

const LIMIT_DEFAULT = 50;
const LIMIT_MAX = 100;

const THIN_EVENTS =
  'Events are thin: a type plus the ids of the resource it is about under `data` (e.g. { status_report: "45" }), never a snapshot. Fetch the resource with get_status_report, get_maintenance, get_incident or get_monitor, passing the id as an integer; find a status_page, page_component, notification or private_location by its id in list_status_pages, list_page_components, list_notifications or list_private_locations.';

const EventOutput = z.object({
  id: z.number().int(),
  type: z.string(),
  data: z.record(z.string(), z.string()),
  createdAt: z.string(),
});

function toEventItem(e: EventRecord): z.infer<typeof EventOutput> {
  return {
    id: e.id,
    type: e.type,
    data: e.data,
    createdAt: e.createdAt.toISOString(),
  };
}

const ListEventTypesInput = z.object({});

const ListEventTypesOutput = z.object({
  items: z.array(
    z.object({
      type: z.string(),
      description: z.string(),
      subscribable: z.boolean(),
    }),
  ),
});

export const listEventTypesTool: AgentTool<
  z.infer<typeof ListEventTypesInput>,
  z.infer<typeof ListEventTypesOutput>
> = {
  name: "list_event_types",
  description:
    "List every webhook event type openstatus records, with what emits it. `subscribable` types are the values `create_webhook_endpoint` and `update_webhook_endpoint` accept; `webhook.test` is sent only by `send_webhook_test_event`. This is the static catalog, not workspace history — use `list_events` for recorded events.",
  scope: "any",
  destructive: false,
  inputSchema: ListEventTypesInput,
  outputSchema: ListEventTypesOutput,
  async run() {
    return {
      items: webhookEventTypes.map((type) => ({
        type,
        description: webhookEvents[type].description,
        subscribable: type !== TEST_EVENT_TYPE,
      })),
    };
  },
};

const ListEventsInput = z.object({
  type: webhookEventTypeSchema
    .optional()
    .describe("If set, only events of this type (see list_event_types)."),
  page: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe("1-indexed page number (default 1)."),
  perPage: z
    .number()
    .int()
    .min(1)
    .max(LIMIT_MAX)
    .default(LIMIT_DEFAULT)
    .describe(`Items per page (default ${LIMIT_DEFAULT}, max ${LIMIT_MAX}).`),
});

const ListEventsOutput = z.object({
  items: z.array(EventOutput),
  pagination: z.object({
    page: z.number().int(),
    perPage: z.number().int(),
    totalSize: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export const listEventsTool: AgentTool<
  z.infer<typeof ListEventsInput>,
  z.infer<typeof ListEventsOutput>
> = {
  name: "list_events",
  description: `List the webhook events recorded in this workspace (changes to status reports, maintenances, incidents, monitors, status pages/components, notification channels and private locations), newest first, kept ${EVENT_RETENTION_DAYS} days. Use to find what changed and when; \`get_event\` returns one event's body and \`list_webhook_deliveries\` shows whether an endpoint received it. ${THIN_EVENTS} Paginated: raise \`page\` up to \`pagination.totalPages\`.`,
  scope: "incidents:read",
  destructive: false,
  inputSchema: ListEventsInput,
  outputSchema: ListEventsOutput,
  async run({ ctx, input }) {
    const { type, page, perPage } = input;
    const result = await listEvents({
      ctx,
      input: { type, limit: perPage, offset: (page - 1) * perPage },
    });
    return {
      items: result.data.map(toEventItem),
      pagination: {
        page,
        perPage,
        totalSize: result.totalSize,
        totalPages: Math.max(1, Math.ceil(result.totalSize / perPage)),
      },
    };
  },
};

const GetEventInput = z.object({
  eventId: z
    .number()
    .int()
    .describe("Event id. Resolve via list_events — never guess."),
});

export const getEventTool: AgentTool<
  z.infer<typeof GetEventInput>,
  z.infer<typeof EventOutput>
> = {
  name: "get_event",
  description: `Get one webhook event by id: the same thin body its webhook deliveries carry. ${THIN_EVENTS} Use after \`list_events\` or \`list_webhook_deliveries\` (each delivery includes its \`eventId\`) when you need the event itself; for delivery status use \`list_webhook_deliveries\`. Never guess the id.`,
  scope: "incidents:read",
  destructive: false,
  inputSchema: GetEventInput,
  outputSchema: EventOutput,
  async run({ ctx, input }) {
    return toEventItem(await getEvent({ ctx, input: { id: input.eventId } }));
  },
};
