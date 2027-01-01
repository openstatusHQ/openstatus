import { subscribableEventTypes } from "@openstatus/webhook";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { emitEvent } from "../../webhook";
import { agentTools, isAgentToolAvailable } from "../index";

let ctx: ServiceContext;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
});

const withDb = (tx: DB): ServiceContext => ({ ...ctx, db: tx });

const WEBHOOK_TOOLS = [
  agentTools.list_event_types,
  agentTools.list_events,
  agentTools.get_event,
  agentTools.list_webhook_endpoints,
  agentTools.create_webhook_endpoint,
  agentTools.update_webhook_endpoint,
  agentTools.delete_webhook_endpoint,
  agentTools.list_webhook_deliveries,
  agentTools.replay_webhook_delivery,
  agentTools.send_webhook_test_event,
];

describe("webhook agent tools", () => {
  test("available in every workspace", () => {
    for (const tool of WEBHOOK_TOOLS) {
      expect(isAgentToolAvailable(tool, { id: 999_999 }), tool.name).toBe(true);
    }
  });

  test("list_event_types is the catalog", async () => {
    const tool = agentTools.list_event_types;
    const out = tool.outputSchema.parse(await tool.run({ ctx, input: {} }));
    expect(out.items.filter((i) => i.subscribable).map((i) => i.type)).toEqual(
      subscribableEventTypes,
    );
    expect(out.items.find((i) => !i.subscribable)?.type).toBe("webhook.test");
  });

  test("endpoint lifecycle never returns the URL path or a secret", async () => {
    await withTestTransaction(async (tx) => {
      const created = await agentTools.create_webhook_endpoint.run({
        ctx: withDb(tx),
        input: {
          url: "https://hooks.example.com/in/s3cr3t?token=t0k3n",
          description: "Ops bridge",
          eventTypes: ["incident.created"],
        },
      });
      expect(created).toMatchObject({
        host: "hooks.example.com",
        status: "active",
        eventTypes: ["incident.created"],
      });
      expect(
        agentTools.create_webhook_endpoint.outputSchema.safeParse(created)
          .success,
      ).toBe(true);
      expect(JSON.stringify(created)).not.toMatch(/s3cr3t|t0k3n|whsec_/);

      const listed = await agentTools.list_webhook_endpoints.run({
        ctx: withDb(tx),
        input: {},
      });
      expect(listed.items.map((e) => e.id)).toEqual([created.id]);
      expect(JSON.stringify(listed)).not.toMatch(/s3cr3t|t0k3n|whsec_/);

      const disabled = await agentTools.update_webhook_endpoint.run({
        ctx: withDb(tx),
        input: { endpointId: created.id, status: "disabled" },
      });
      expect(disabled).toMatchObject({
        status: "disabled",
        disabledReason: "manual",
      });
      const enabled = await agentTools.update_webhook_endpoint.run({
        ctx: withDb(tx),
        input: { endpointId: created.id, status: "active" },
      });
      expect(enabled.status).toBe("active");

      const delivery = await agentTools.send_webhook_test_event.run({
        ctx: withDb(tx),
        input: { endpointId: created.id },
      });
      expect(delivery).toMatchObject({
        endpointId: created.id,
        trigger: "test",
        status: "pending",
      });

      const deliveries = await agentTools.list_webhook_deliveries.run({
        ctx: withDb(tx),
        input: { endpointId: created.id, page: 1, perPage: 50 },
      });
      expect(deliveries.items).toMatchObject([
        { id: delivery.id, eventType: "webhook.test" },
      ]);
      expect(deliveries.pagination).toEqual({
        page: 1,
        perPage: 50,
        totalSize: 1,
        totalPages: 1,
      });
      expect(
        agentTools.list_webhook_deliveries.outputSchema.safeParse(deliveries)
          .success,
      ).toBe(true);

      await expect(
        agentTools.replay_webhook_delivery.run({
          ctx: withDb(tx),
          input: { deliveryId: delivery.id },
        }),
      ).rejects.toThrow(/pending/);

      expect(
        await agentTools.delete_webhook_endpoint.run({
          ctx: withDb(tx),
          input: { endpointId: created.id },
        }),
      ).toEqual({ id: created.id, success: true });
      expect(
        (
          await agentTools.list_webhook_endpoints.run({
            ctx: withDb(tx),
            input: {},
          })
        ).items,
      ).toEqual([]);
    });
  });

  test("events are thin and paginate by page", async () => {
    await withTestTransaction(async (tx) => {
      for (const id of ["1", "2", "3"]) {
        await emitEvent(tx, withDb(tx), {
          type: "status_report.created",
          data: { status_report: id },
        });
      }
      const page1 = await agentTools.list_events.run({
        ctx: withDb(tx),
        input: { page: 1, perPage: 2 },
      });
      expect(page1.items.map((e) => e.data)).toEqual([
        { status_report: "3" },
        { status_report: "2" },
      ]);
      expect(page1.pagination).toMatchObject({ totalSize: 3, totalPages: 2 });
      const page2 = await agentTools.list_events.run({
        ctx: withDb(tx),
        input: { page: 2, perPage: 2 },
      });
      expect(page2.items.map((e) => e.data)).toEqual([{ status_report: "1" }]);

      const first = page2.items[0];
      if (!first) throw new Error("no event");
      const one = await agentTools.get_event.run({
        ctx: withDb(tx),
        input: { eventId: first.id },
      });
      expect(one).toEqual(first);
      expect(agentTools.get_event.outputSchema.safeParse(one).success).toBe(
        true,
      );

      const filtered = await agentTools.list_events.run({
        ctx: withDb(tx),
        input: { type: "incident.created", page: 1, perPage: 50 },
      });
      expect(filtered.items).toEqual([]);
    });
  });
});
