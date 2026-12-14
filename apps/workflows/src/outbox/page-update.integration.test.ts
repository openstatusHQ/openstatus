import { db, eq, inArray } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  page,
  pageComponent,
  pageSubscriber,
  pageSubscriberToPageComponent,
  selectWorkspaceSchema,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { type Store, createOutbox, createStore } from "@openstatus/outbox";
import type { ServiceContext } from "@openstatus/services";
import {
  WebhookSendError,
  pageUpdateSubjectKey,
} from "@openstatus/services/page-update";
import {
  getPageUpdateDelivery,
  listPageUpdateFailures,
} from "@openstatus/services/page-update/delivery-status";
import {
  addStatusReportUpdate,
  createStatusReport,
} from "@openstatus/services/status-report";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import {
  type PageUpdateHandlerDeps,
  attachPageUpdateHandlers,
} from "./handlers";
import { defaultPageUpdateHandlerDeps } from "./handlers/page-update";
import { LANES, type Lane } from "./index";

// From the mutation to the provider call on a real database: the status
// report service writes the fan-out row in its transaction, a real outbox over
// the real store claims it, the real fan-out expands it, the real loader reads
// each delivery, and only the senders are fakes.

// Resolved once for the file: the mutations read the flag from the env.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";

const TEST_PREFIX = "wf-outbox-page-update-e2e";

let ctx: ServiceContext;
let workspaceId: number;
const pageIds: number[] = [];
const subjects: string[] = [];

/**
 * A rescheduled row is put ten minutes further out, so it is not due again
 * while this file runs: no real waiting, and exactly one attempt.
 */
const AHEAD_MS = 10 * 60_000;

/**
 * The real store, limited to this suite's workspace: other suites may have
 * committed `page_update.*` rows in the same database, and this one must not
 * deliver them. Theirs are handed straight back. Backoffs are pushed
 * `AHEAD_MS` out.
 */
function suiteStore(): Store {
  const real = createStore(db);
  return {
    ...real,
    async claim(args) {
      const rows = await real.claim(args);
      const foreign = rows.filter((r) => r.workspaceId !== workspaceId);
      if (foreign.length > 0) {
        await real.release(
          foreign.map((r) => r.id),
          args.workerId,
        );
      }
      return rows.filter((r) => r.workspaceId === workspaceId);
    },
    reschedule(entries, workerId) {
      return real.reschedule(
        entries.map((e) => ({
          ...e,
          delaySeconds: e.delaySeconds + AHEAD_MS / 1000,
        })),
        workerId,
      );
    },
  };
}

function setup(
  over: Partial<PageUpdateHandlerDeps> = {},
  random: () => number = () => 0,
) {
  const deps: PageUpdateHandlerDeps = {
    ...defaultPageUpdateHandlerDeps,
    sendEmailBatch: vi.fn(async () => ({ ok: true as const })),
    sendWebhook: vi.fn(async () => {}),
    sendSlack: vi.fn(async () => ({ status: "delivered" as const })),
    reportDead: vi.fn(),
    ...over,
  };
  const instance = createOutbox<Lane>({
    store: suiteStore(),
    lanes: LANES,
    now: () => Date.now() + AHEAD_MS,
    random,
  });
  attachPageUpdateHandlers(instance, deps);
  return { deps, instance };
}

/** Drains every lane until a pass claims nothing. */
async function drainUntilIdle(instance: ReturnType<typeof setup>["instance"]) {
  for (let pass = 0; pass < 20; pass++) {
    const summary = await instance.drain();
    if (summary.claimed === 0) return;
  }
  throw new Error("outbox did not go idle");
}

async function newPage() {
  const row = await db
    .insert(page)
    .values({
      workspaceId,
      title: `${TEST_PREFIX}-page`,
      description: "test page",
      slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
      customDomain: "",
    })
    .returning()
    .get();
  pageIds.push(row.id);
  const [componentA, componentB] = await db
    .insert(pageComponent)
    .values(
      ["a", "b"].map((n) => ({
        workspaceId,
        pageId: row.id,
        type: "static" as const,
        name: `${TEST_PREFIX}-${n}`,
      })),
    )
    .returning();
  if (!componentA || !componentB) throw new Error("components not created");
  return {
    pageId: row.id,
    componentA: componentA.id,
    componentB: componentB.id,
  };
}

async function subscriber(
  pageId: number,
  values: Partial<typeof pageSubscriber.$inferInsert> &
    Pick<typeof pageSubscriber.$inferInsert, "channelType">,
  componentIds: number[] = [],
) {
  const row = await db
    .insert(pageSubscriber)
    .values({
      pageId,
      source: "vendor",
      acceptedAt: new Date(),
      token: crypto.randomUUID(),
      ...values,
    })
    .returning()
    .get();
  if (componentIds.length > 0) {
    await db.insert(pageSubscriberToPageComponent).values(
      componentIds.map((pageComponentId) => ({
        pageSubscriberId: row.id,
        pageComponentId,
      })),
    );
  }
  return row.id;
}

/** A report on component A, then an update published with `notify`. */
async function publish(pageId: number, componentId: number, message: string) {
  const { statusReport } = await createStatusReport({
    ctx,
    input: {
      title: `${TEST_PREFIX}-report`,
      status: "investigating",
      message: "looking",
      date: new Date(),
      pageId,
      pageComponentIds: [componentId],
    },
  });
  const { statusReportUpdate } = await addStatusReportUpdate({
    ctx,
    input: {
      statusReportId: statusReport.id,
      status: "identified",
      message,
      notify: true,
    },
  });
  const subjectKey = pageUpdateSubjectKey(
    "status_report_update",
    statusReportUpdate.id,
    statusReportUpdate.createdAt,
  );
  subjects.push(subjectKey);
  return { updateId: statusReportUpdate.id, subjectKey };
}

function rowsFor(subjectKey: string) {
  return db
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, subjectKey))
    .orderBy(outbox.id)
    .all();
}

beforeAll(async () => {
  const { workspace, user } = await createTestWorkspace();
  workspaceId = workspace.id;
  ctx = {
    workspace: selectWorkspaceSchema.parse(workspace),
    actor: { type: "user", userId: user.id },
  };
});

afterAll(async () => {
  if (subjects.length > 0) {
    await db.delete(outbox).where(inArray(outbox.subjectKey, subjects));
    await db
      .delete(outboxDeadLetter)
      .where(inArray(outboxDeadLetter.subjectKey, subjects));
  }
  // cascades to reports, components and subscribers
  if (pageIds.length > 0) {
    await db.delete(page).where(inArray(page.id, pageIds));
  }
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

describe("subscriber notifications through the outbox", () => {
  test("an update reaches every matching subscriber once, on every channel", async () => {
    const { pageId, componentA, componentB } = await newPage();
    const subs = {
      email: await subscriber(pageId, {
        channelType: "email",
        email: `${TEST_PREFIX}@example.com`,
      }),
      webhook: await subscriber(pageId, {
        channelType: "webhook",
        webhookUrl: "https://hooks.example.com/status",
      }),
      slack: await subscriber(pageId, {
        channelType: "slack",
        slackChannelId: "C1",
        channelConfig: JSON.stringify({ teamId: "T1", channelId: "C1" }),
      }),
      unsubscribed: await subscriber(pageId, {
        channelType: "email",
        email: `${TEST_PREFIX}-gone@example.com`,
        unsubscribedAt: new Date(),
      }),
      otherComponent: await subscriber(
        pageId,
        { channelType: "email", email: `${TEST_PREFIX}-b@example.com` },
        [componentB],
      ),
    };

    const { updateId, subjectKey } = await publish(
      pageId,
      componentA,
      "root cause identified",
    );

    // the mutation wrote only the fan-out row
    const before = await rowsFor(subjectKey);
    expect(before.map((r) => [r.kind, r.deliveryStatus])).toEqual([
      ["page_update.fanout", "pending"],
    ]);

    const { deps, instance } = setup();
    await drainUntilIdle(instance);

    const rows = await rowsFor(subjectKey);
    const [fanout, ...deliveries] = rows;
    expect(fanout).toMatchObject({
      kind: "page_update.fanout",
      deliveryStatus: "settled",
      outcome: "delivered",
    });

    const bySubscriber = new Map(
      deliveries.map((r) => [
        (r.payload as { subscriberId: number }).subscriberId,
        r,
      ]),
    );
    expect([...bySubscriber.keys()].sort((a, b) => a - b)).toEqual(
      [subs.email, subs.webhook, subs.slack].sort((a, b) => a - b),
    );
    expect(bySubscriber.get(subs.email)?.kind).toBe("page_update.email");
    expect(bySubscriber.get(subs.webhook)?.kind).toBe("page_update.webhook");
    expect(bySubscriber.get(subs.slack)?.kind).toBe("page_update.slack");
    for (const row of deliveries) {
      // ids only: no address, URL or text
      expect(row.payload).toEqual({
        type: "status_report_update",
        updateId,
        subscriberId: (row.payload as { subscriberId: number }).subscriberId,
      });
      expect(row).toMatchObject({
        deliveryStatus: "settled",
        outcome: "delivered",
        attempts: 1,
      });
    }

    expect(deps.sendEmailBatch).toHaveBeenCalledOnce();
    const email = vi.mocked(deps.sendEmailBatch).mock.calls[0]?.[0];
    expect(email?.subscriptions.map((s) => [s.id, s.email])).toEqual([
      [subs.email, `${TEST_PREFIX}@example.com`],
    ]);
    expect(email?.pageUpdate).toMatchObject({
      title: `${TEST_PREFIX}-report`,
      status: "identified",
      message: "root cause identified",
      updateId,
    });
    expect(email?.idempotencyKey).toMatch(/^page-update-email:/);

    expect(deps.sendWebhook).toHaveBeenCalledOnce();
    const webhook = vi.mocked(deps.sendWebhook).mock.calls[0]?.[0];
    expect(webhook?.subscription).toMatchObject({
      id: subs.webhook,
      webhookUrl: "https://hooks.example.com/status",
    });
    expect(webhook?.pageUpdate.message).toBe("root cause identified");
    expect(webhook?.idempotencyKey).toBe(`${subjectKey}:sub:${subs.webhook}`);

    expect(deps.sendSlack).toHaveBeenCalledOnce();
    const [slackSub, slackUpdate] =
      vi.mocked(deps.sendSlack).mock.calls[0] ?? [];
    expect(slackSub).toMatchObject({ id: subs.slack, slackChannelId: "C1" });
    expect(slackUpdate?.message).toBe("root cause identified");

    expect(deps.reportDead).not.toHaveBeenCalled();
    expect(
      await getPageUpdateDelivery({
        ctx,
        input: { type: "status_report_update", updateId },
      }),
    ).toEqual({
      state: "done",
      delivered: 3,
      pending: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      partial: false,
    });
  });

  test("a 500 is rescheduled and stays pending; a 410 is dead-lettered and listed", async () => {
    const { pageId, componentA } = await newPage();
    const flaky = await subscriber(pageId, {
      channelType: "webhook",
      webhookUrl: "https://flaky.example.com/hook",
    });
    const gone = await subscriber(pageId, {
      channelType: "webhook",
      webhookUrl: "https://gone.example.com/hook",
    });
    const { updateId, subjectKey } = await publish(
      pageId,
      componentA,
      "still looking",
    );

    const sendWebhook = vi.fn<PageUpdateHandlerDeps["sendWebhook"]>(
      async ({ subscription }) => {
        throw new WebhookSendError("failed", {
          httpStatus: subscription.id === gone ? 410 : 500,
        });
      },
    );
    const { deps, instance } = setup({ sendWebhook });
    const startedAt = Math.floor(Date.now() / 1000);
    await drainUntilIdle(instance);

    // one attempt each: the retry is not due within this test
    expect(sendWebhook).toHaveBeenCalledTimes(2);

    const rows = await rowsFor(subjectKey);
    expect(rows.map((r) => r.kind)).toEqual([
      "page_update.fanout",
      "page_update.webhook",
    ]);
    const retried = rows[1];
    expect(retried?.payload).toMatchObject({ subscriberId: flaky });
    expect(retried).toMatchObject({
      deliveryStatus: "pending",
      attempts: 1,
      lastError: "webhook: HTTP 500",
      lockedBy: null,
    });
    expect(retried?.nextAttemptAt).toBeGreaterThan(startedAt + AHEAD_MS / 1000);

    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.subjectKey, subjectKey))
      .all();
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({
      kind: "page_update.webhook",
      finalError: "webhook: HTTP 410",
      payload: { type: "status_report_update", updateId, subscriberId: gone },
    });
    expect(deps.reportDead).toHaveBeenCalledOnce();

    const failures = await listPageUpdateFailures({
      ctx,
      input: { type: "status_report_update", updateId },
    });
    expect(failures).toEqual([
      expect.objectContaining({
        channel: "webhook",
        recipient: "gone.example.com",
        finalError: "webhook: HTTP 410",
        attempts: 1,
      }),
    ]);
    expect(
      await getPageUpdateDelivery({
        ctx,
        input: { type: "status_report_update", updateId },
      }),
    ).toEqual({
      state: "sending",
      delivered: 0,
      pending: 1,
      failed: 1,
      skipped: 0,
      canceled: 0,
      partial: false,
    });
  });

  test("a failed email batch retries as one batch with the same idempotency key, whatever the jitter", async () => {
    const { pageId, componentA } = await newPage();
    const first = await subscriber(pageId, {
      channelType: "email",
      email: `${TEST_PREFIX}-1@example.com`,
    });
    const second = await subscriber(pageId, {
      channelType: "email",
      email: `${TEST_PREFIX}-2@example.com`,
    });
    const { subjectKey } = await publish(pageId, componentA, "batched");

    const sendEmailBatch = vi
      .fn<PageUpdateHandlerDeps["sendEmailBatch"]>()
      .mockResolvedValueOnce({
        ok: false,
        code: "internal_server_error",
        retryable: true,
      })
      .mockResolvedValue({ ok: true });
    // a different jitter on every call: rows rescheduled one by one would
    // come back at different times and be claimed apart
    let jitter = 0;
    const { instance } = setup({ sendEmailBatch }, () => {
      jitter = (jitter + 0.37) % 1;
      return jitter;
    });
    await drainUntilIdle(instance);
    expect(sendEmailBatch).toHaveBeenCalledOnce();

    const retried = (await rowsFor(subjectKey)).filter(
      (r) => r.kind === "page_update.email",
    );
    expect(retried).toHaveLength(2);
    expect(new Set(retried.map((r) => r.nextAttemptAt)).size).toBe(1);
    expect(retried.map((r) => r.deliveryStatus)).toEqual([
      "pending",
      "pending",
    ]);

    // the backoff has passed
    await db
      .update(outbox)
      .set({ nextAttemptAt: Math.floor(Date.now() / 1000) - 1 })
      .where(
        inArray(
          outbox.id,
          retried.map((r) => r.id),
        ),
      );
    await drainUntilIdle(instance);

    expect(sendEmailBatch).toHaveBeenCalledTimes(2);
    const [failedCall, retryCall] = sendEmailBatch.mock.calls.map((c) => c[0]);
    expect(retryCall?.idempotencyKey).toBe(failedCall?.idempotencyKey);
    expect(retryCall?.subscriptions.map((s) => s.id).sort()).toEqual(
      [first, second].sort(),
    );
    const settled = (await rowsFor(subjectKey)).filter(
      (r) => r.kind === "page_update.email",
    );
    for (const row of settled) {
      expect(row).toMatchObject({ deliveryStatus: "settled", attempts: 2 });
    }
  });
});
