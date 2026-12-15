import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createInnerTRPCContext } from "../../trpc";
import { stripe } from "./shared";
import { PLANS } from "./utils";
import { webhookRouter } from "./webhook";

// The real `setupAnalytics` is a no-op outside production, so the events the
// webhook decides to send are captured here instead.
const { tracked } = vi.hoisted(() => ({
  tracked: [] as Record<string, unknown>[],
}));
vi.mock("@openstatus/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/analytics")>()),
  setupAnalytics: () =>
    Promise.resolve({
      track: (event: Record<string, unknown>) => {
        tracked.push(event);
        return Promise.resolve(null);
      },
    }),
}));

const price = (plan: string) =>
  PLANS.find((p) => p.plan === plan)?.price.monthly.priceIds.test;
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);

function subscription(
  customer: string,
  plan: string,
  overrides: Partial<Stripe.Subscription> = {},
) {
  return {
    id: "sub_tracking_1",
    customer,
    status: "active",
    currency: "usd",
    created: now() - DAY,
    cancel_at_period_end: false,
    metadata: {},
    items: {
      data: [
        {
          price: {
            id: price(plan),
            unit_amount: 3000,
            recurring: { interval: "month" },
          },
          quantity: 1,
          current_period_end: now() + 30 * DAY,
        },
      ],
    },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function event(
  type: string,
  object: unknown,
  previous_attributes?: Record<string, unknown>,
) {
  return {
    event: {
      id: `evt_${crypto.randomUUID()}`,
      created: now(),
      type,
      data: { object: object as Record<string, unknown>, previous_attributes },
    },
  };
}

const caller = () =>
  webhookRouter.createCaller(createInnerTRPCContext({ session: null }));
const names = () => tracked.map((e) => e.name);
const find = (name: string) => tracked.find((e) => e.name === name);

describe("stripe webhook tracking", () => {
  let live: Stripe.Subscription[];
  let stubs: { mockRestore: () => void }[];

  beforeEach(() => {
    tracked.length = 0;
    live = [];
    stubs = [
      vi
        .spyOn(stripe.subscriptions, "list")
        .mockImplementation(
          () => ({ autoPagingToArray: () => Promise.resolve(live) }) as any,
        ),
    ];
  });

  afterEach(() => {
    for (const s of stubs) s.mockRestore();
  });

  async function seed(plan: "free" | "starter" | "team") {
    const stripeId = `cus_${crypto.randomUUID()}`;
    await createTestWorkspace({ plan, stripeId });
    return stripeId;
  }

  test("an in-place plan change is an upgrade even once the workspace row has the new plan", async () => {
    // `getCheckoutSession` wrote `team` before this webhook was delivered.
    const stripeId = await seed("team");
    const current = subscription(stripeId, "team");
    live = [current];

    await caller().customerSubscriptionUpdated(
      event("customer.subscription.updated", current, {
        items: { data: [{ price: { id: price("starter") } }] },
      }),
    );

    expect(names()).toEqual(["workspace_upgraded"]);
    expect(find("workspace_upgraded")).toMatchObject({
      fromPlan: "starter",
      toPlan: "team",
      interval: "month",
    });
  });

  test("an in-place move to a smaller plan is a downgrade", async () => {
    const stripeId = await seed("starter");
    const current = subscription(stripeId, "starter");
    live = [current];

    await caller().customerSubscriptionUpdated(
      event("customer.subscription.updated", current, {
        items: { data: [{ price: { id: price("team") } }] },
      }),
    );

    expect(names()).toEqual(["workspace_downgraded"]);
    expect(find("workspace_downgraded")).toMatchObject({
      fromPlan: "team",
      toPlan: "starter",
    });
  });

  test("an update that leaves the plan alone sends nothing", async () => {
    const stripeId = await seed("team");
    const current = subscription(stripeId, "team");
    live = [current];

    await caller().customerSubscriptionUpdated(
      event("customer.subscription.updated", current, {
        // an add-on was added: the plan item is in the previous items too
        items: { data: [{ price: { id: price("team") } }] },
      }),
    );
    await caller().customerSubscriptionUpdated(
      event("customer.subscription.updated", current, { metadata: {} }),
    );

    expect(names()).toEqual([]);
  });

  test("a converted trial starts a subscription without being an upgrade", async () => {
    const stripeId = await seed("starter");
    const current = subscription(stripeId, "starter", {
      trial_end: now() - 60,
    });
    live = [current];

    await caller().customerSubscriptionUpdated(
      event("customer.subscription.updated", current, { status: "trialing" }),
    );

    expect(names()).toEqual(["trial_converted", "subscription_started"]);
    expect(find("subscription_started")).toMatchObject({
      via: "trial",
      toPlan: "starter",
      mrr: 30,
    });
  });

  test("a checkout without trial is an upgrade and starts a subscription", async () => {
    const stripeId = await seed("free");
    const sub = subscription(stripeId, "starter");
    live = [sub];
    stubs.push(
      vi
        .spyOn(stripe.subscriptions, "retrieve")
        .mockImplementation(() =>
          Promise.resolve(sub as Stripe.Response<Stripe.Subscription>),
        ),
    );

    await caller().sessionCompleted(
      event("checkout.session.completed", {
        mode: "subscription",
        customer: stripeId,
        subscription: sub.id,
      }),
    );

    expect(names()).toEqual(["workspace_upgraded", "subscription_started"]);
    expect(find("subscription_started")).toMatchObject({
      via: "checkout",
      fromPlan: "free",
      toPlan: "starter",
    });
  });

  test("cancelling a paid subscription downgrades and ends the subscription", async () => {
    const stripeId = await seed("starter");
    live = [];
    stubs.push(
      vi
        .spyOn(stripe.customers, "retrieve")
        .mockImplementation(() =>
          Promise.resolve({ email: null, deleted: false } as never),
        ),
    );

    await caller().customerSubscriptionDeleted(
      event(
        "customer.subscription.deleted",
        subscription(stripeId, "starter", {
          status: "canceled",
          cancellation_details: {
            reason: "cancellation_requested",
          } as Stripe.Subscription.CancellationDetails,
        }),
      ),
    );

    expect(names()).toEqual(["workspace_downgraded", "subscription_ended"]);
    expect(find("subscription_ended")).toMatchObject({
      fromPlan: "starter",
      cancellationReason: "cancellation_requested",
      mrr: 30,
    });
  });
});
