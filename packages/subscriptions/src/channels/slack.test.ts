import { describe, expect, test } from "vitest";

import type { PageUpdate, Subscription } from "../types";
import {
  type SlackClient,
  createSlackChannel,
  validateSlackConfig,
} from "./slack";
import { createMemoryAnchorStore } from "./slack-store";

interface RecordedCall {
  method: "post" | "update";
  channel: string;
  thread_ts?: string;
  ts?: string;
  text?: string;
}

function slackError(code: string) {
  const error = new Error("slack error") as Error & {
    data?: { error?: string };
  };
  error.data = { error: code };
  return error;
}

function makeClient(
  opts: { failPostWith?: string; failUpdateWith?: string } = {},
) {
  const calls: RecordedCall[] = [];
  let counter = 0;
  const client: SlackClient = {
    async postMessage(args) {
      calls.push({
        method: "post",
        channel: args.channel,
        thread_ts: args.thread_ts,
        text: (args as { text?: string }).text,
      });
      if (opts.failPostWith) throw slackError(opts.failPostWith);
      counter += 1;
      return { ts: `1700000000.000${counter}` };
    },
    async update(args) {
      calls.push({ method: "update", channel: args.channel, ts: args.ts });
      if (opts.failUpdateWith) throw slackError(opts.failUpdateWith);
      return { ts: args.ts };
    },
  };
  return { client, calls };
}

function makeSub(over: Partial<Subscription> = {}): Subscription {
  return {
    id: 1,
    pageId: 1,
    pageName: "Acme",
    pageSlug: "acme",
    customDomain: null,
    componentIds: [],
    channelType: "slack",
    slackChannelId: "C1",
    channelConfig: JSON.stringify({ teamId: "T1", channelId: "C1" }),
    ...over,
  };
}

function makeUpdate(over: Partial<PageUpdate> = {}): PageUpdate {
  return {
    id: 10,
    pageId: 1,
    title: "API degraded",
    status: "investigating",
    message: "investigating",
    pageComponentIds: [],
    pageComponents: [],
    date: "2026-01-01T10:00:00.000Z",
    updateId: 100,
    ...over,
  };
}

const noopUnsub = async () => {};
const token = async () => "xoxb-test";
const REPORT = { kind: "report", id: 10 } as const;
const MAINTENANCE = { kind: "maintenance", id: 10 } as const;

describe("createSlackChannel", () => {
  test("first update opens the thread (root post, no update, anchor set)", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications([makeSub()], makeUpdate());

    expect(calls.filter((c) => c.method === "post").length).toBe(1);
    expect(calls[0]?.thread_ts).toBeUndefined();
    expect(calls.some((c) => c.method === "update")).toBe(false);
    expect(await store.getAnchor(REPORT, 1)).not.toBeNull();
  });

  test("subsequent update backfills the first update then replies in thread and re-renders root", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ updateId: 100, message: "first update" }),
    );
    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({
        updateId: 101,
        status: "monitoring",
        message: "second update",
      }),
    );

    const posts = calls.filter((c) => c.method === "post");
    // root post + backfill of the first update + reply for the second update
    expect(posts.length).toBe(3);
    // The first update is preserved in the thread, not lost to the root re-render.
    expect(posts[1]?.thread_ts).toBe("1700000000.0001");
    expect(posts[1]?.text).toContain("first update");
    expect(posts[2]?.thread_ts).toBe("1700000000.0001");
    expect(posts[2]?.text).toContain("second update");
    expect(calls.some((c) => c.method === "update")).toBe(true);
  });

  test("third update does not backfill the first update again", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ updateId: 100, message: "first update" }),
    );
    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ updateId: 101, message: "second update" }),
    );
    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ updateId: 102, message: "third update" }),
    );

    const backfills = calls.filter(
      (c) => c.method === "post" && c.text?.includes("first update"),
    );
    expect(backfills.length).toBe(1);
  });

  test("same update delivered twice posts once (idempotent)", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications([makeSub()], makeUpdate({ updateId: 100 }));
    await channel.sendNotifications([makeSub()], makeUpdate({ updateId: 100 }));

    expect(calls.filter((c) => c.method === "post").length).toBe(1);
  });

  test("failed post releases the reservation so a retry re-posts", async () => {
    let attempts = 0;
    const posts: number[] = [];
    const client: SlackClient = {
      async postMessage() {
        attempts += 1;
        posts.push(attempts);
        if (attempts === 1) {
          // Non-terminal error: runSlack returns null, no soft-unsubscribe.
          const error = new Error("slack error") as Error & {
            data?: { error?: string };
          };
          error.data = { error: "ratelimited" };
          throw error;
        }
        return { ts: "1700000000.0001" };
      },
      async update(args) {
        return { ts: args.ts };
      },
    };
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications([makeSub()], makeUpdate({ updateId: 100 }));
    await channel.sendNotifications([makeSub()], makeUpdate({ updateId: 100 }));

    // First attempt failed and released; second attempt reserved again and posted.
    expect(posts.length).toBe(2);
  });

  test("missing bot token delivers nothing", async () => {
    const { client, calls } = makeClient();
    const channel = createSlackChannel({
      store: createMemoryAnchorStore(),
      createClient: () => client,
      getBotToken: async () => null,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications([makeSub()], makeUpdate());
    expect(calls.length).toBe(0);
  });

  test("terminal error soft-unsubscribes the row", async () => {
    const { client } = makeClient({ failPostWith: "channel_not_found" });
    const unsubscribed: number[] = [];
    const channel = createSlackChannel({
      store: createMemoryAnchorStore(),
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: async (id) => {
        unsubscribed.push(id);
      },
    });

    await channel.sendNotifications([makeSub({ id: 7 })], makeUpdate());
    expect(unsubscribed).toEqual([7]);
  });

  test("token error leaves subscribers intact and aborts the team batch", async () => {
    const { client, calls } = makeClient({ failPostWith: "invalid_auth" });
    const unsubscribed: number[] = [];
    const channel = createSlackChannel({
      store: createMemoryAnchorStore(),
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: async (id) => {
        unsubscribed.push(id);
      },
    });

    await channel.sendNotifications(
      [
        makeSub({ id: 1, slackChannelId: "C1" }),
        makeSub({ id: 2, slackChannelId: "C2" }),
      ],
      makeUpdate(),
    );

    // No subscriber unsubscribed, and the second member is never attempted.
    expect(unsubscribed).toEqual([]);
    expect(calls.filter((c) => c.method === "post").length).toBe(1);
  });

  test("maintenance threads like a report: root, then backfill + reply + re-render", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });
    const maintenance = {
      status: "maintenance" as const,
      startsAt: "2026-01-02T00:00:00.000Z",
      endsAt: "2026-01-02T02:00:00.000Z",
    };

    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ ...maintenance, updateId: 200, message: "scheduled" }),
    );
    expect(calls.filter((c) => c.method === "post").length).toBe(1);
    expect(calls[0]?.thread_ts).toBeUndefined();
    expect(await store.getAnchor(MAINTENANCE, 1)).not.toBeNull();

    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ ...maintenance, updateId: 201, message: "starting now" }),
    );
    const posts = calls.filter((c) => c.method === "post");
    expect(posts.length).toBe(3);
    expect(posts[1]?.thread_ts).toBe("1700000000.0001");
    expect(posts[1]?.text).toContain("scheduled");
    expect(posts[2]?.thread_ts).toBe("1700000000.0001");
    expect(posts[2]?.text).toContain("starting now");
    expect(calls.filter((c) => c.method === "update").length).toBe(1);
  });

  test("a maintenance and a report sharing an id keep separate threads", async () => {
    const { client, calls } = makeClient();
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: token,
      softUnsubscribe: noopUnsub,
    });

    await channel.sendNotifications([makeSub()], makeUpdate({ updateId: 100 }));
    await channel.sendNotifications(
      [makeSub()],
      makeUpdate({ status: "maintenance", updateId: 100 }),
    );

    // Both are roots: no thread reply, no root re-render.
    expect(calls.filter((c) => c.method === "post").length).toBe(2);
    expect(calls.every((c) => c.thread_ts === undefined)).toBe(true);
    expect(calls.some((c) => c.method === "update")).toBe(false);
    expect((await store.getAnchor(REPORT, 1))?.ts).toBe("1700000000.0001");
    expect((await store.getAnchor(MAINTENANCE, 1))?.ts).toBe("1700000000.0002");
  });
});

describe("validateSlackConfig", () => {
  test("accepts non-empty teamId and channelId strings", async () => {
    const result = await validateSlackConfig({
      teamId: "T1",
      channelId: "C1",
    });
    expect(result.valid).toBe(true);
  });

  const invalidConfigs: Array<{ label: string; config: unknown }> = [
    { label: "null config", config: null },
    { label: "non-object", config: "T1" },
    { label: "missing teamId", config: { channelId: "C1" } },
    { label: "missing channelId", config: { teamId: "T1" } },
    { label: "null teamId", config: { teamId: null, channelId: "C1" } },
    { label: "numeric channelId", config: { teamId: "T1", channelId: 42 } },
    { label: "empty teamId", config: { teamId: "", channelId: "C1" } },
    { label: "empty channelId", config: { teamId: "T1", channelId: "" } },
  ];

  for (const { label, config } of invalidConfigs) {
    test(`rejects ${label}`, async () => {
      const result = await validateSlackConfig(config);
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });
  }
});

describe("reserveDelivery (memory store)", () => {
  test("only the first reservation for a key wins", async () => {
    const store = createMemoryAnchorStore();
    expect(await store.reserveDelivery(REPORT, 2, 3, "a")).toBe("claimed");
    expect(await store.reserveDelivery(REPORT, 2, 3, "b")).toBe("in_flight");
    // A different updateId is an independent reservation.
    expect(await store.reserveDelivery(REPORT, 2, 4, "b")).toBe("claimed");
  });

  test("a confirmed reservation reads as delivered", async () => {
    const store = createMemoryAnchorStore();
    await store.reserveDelivery(REPORT, 2, 3, "a");
    await store.confirmDelivery(REPORT, 2, 3, "a");
    expect(await store.reserveDelivery(REPORT, 2, 3, "b")).toBe("delivered");
  });

  test("releaseDelivery makes the key reservable again", async () => {
    const store = createMemoryAnchorStore();
    expect(await store.reserveDelivery(REPORT, 2, 3, "a")).toBe("claimed");
    await store.releaseDelivery(REPORT, 2, 3, "a");
    expect(await store.reserveDelivery(REPORT, 2, 3, "b")).toBe("claimed");
  });

  test("an attempt that lost its claim cannot release or confirm the next one", async () => {
    const store = createMemoryAnchorStore();
    await store.reserveDelivery(REPORT, 2, 3, "a");
    // a's claim expired and b claimed
    await store.releaseDelivery(REPORT, 2, 3, "a");
    await store.reserveDelivery(REPORT, 2, 3, "b");

    await store.releaseDelivery(REPORT, 2, 3, "a");
    expect(await store.reserveDelivery(REPORT, 2, 3, "c")).toBe("in_flight");
    await store.confirmDelivery(REPORT, 2, 3, "a");
    expect(await store.reserveDelivery(REPORT, 2, 3, "c")).toBe("in_flight");

    await store.confirmDelivery(REPORT, 2, 3, "b");
    expect(await store.reserveDelivery(REPORT, 2, 3, "c")).toBe("delivered");
  });

  test("a claim that expired unclaimed is still confirmed", async () => {
    const store = createMemoryAnchorStore();
    await store.reserveDelivery(REPORT, 2, 3, "a");
    await store.releaseDelivery(REPORT, 2, 3, "a");
    await store.confirmDelivery(REPORT, 2, 3, "a");
    expect(await store.reserveDelivery(REPORT, 2, 3, "b")).toBe("delivered");
  });
});

describe("createSlackChannel deliver", () => {
  function channelWith(
    opts: {
      failPostWith?: string;
      failUpdateWith?: string;
      token?: string | null;
    } = {},
  ) {
    const { client, calls } = makeClient({
      failPostWith: opts.failPostWith,
      failUpdateWith: opts.failUpdateWith,
    });
    const unsubscribed: number[] = [];
    const store = createMemoryAnchorStore();
    const channel = createSlackChannel({
      store,
      createClient: () => client,
      getBotToken: async () =>
        opts.token === undefined ? "xoxb-test" : opts.token,
      softUnsubscribe: async (id) => {
        unsubscribed.push(id);
      },
    });
    return { channel, calls, unsubscribed, store };
  }

  test("delivers, then reports the same update as a duplicate", async () => {
    const { channel, calls } = channelWith();
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "delivered",
    });
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "duplicate",
    });
    expect(calls.filter((c) => c.method === "post")).toHaveLength(1);
  });

  test("a gone channel is reported with its code and unsubscribes", async () => {
    const { channel, unsubscribed } = channelWith({
      failPostWith: "channel_not_found",
    });
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "channel_gone",
      code: "channel_not_found",
    });
    expect(unsubscribed).toEqual([1]);
  });

  test("a revoked token is reported and leaves the subscriber", async () => {
    const { channel, unsubscribed } = channelWith({
      failPostWith: "token_revoked",
    });
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "token_invalid",
      code: "token_revoked",
    });
    expect(unsubscribed).toEqual([]);
  });

  test("a reply that posted is delivered even when the root re-render finds the token revoked", async () => {
    const { channel, calls } = channelWith({ failUpdateWith: "token_revoked" });
    await channel.deliver(makeSub(), makeUpdate());
    const result = await channel.deliver(
      makeSub(),
      makeUpdate({ updateId: 101, status: "identified" }),
    );
    expect(result).toEqual({
      status: "delivered",
      tokenInvalid: "token_revoked",
    });
    expect(calls.filter((c) => c.thread_ts)).toHaveLength(2);
  });

  test("any other error fails and releases the reservation", async () => {
    const { channel, store } = channelWith({ failPostWith: "ratelimited" });
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "failed",
      code: "ratelimited",
    });
    expect(await store.reserveDelivery(REPORT, 1, 100, "next")).toBe("claimed");
  });

  test("a root that posted is not posted again when the anchor write throws", async () => {
    const { channel, calls, store } = channelWith();
    store.setAnchor = async () => {
      throw new Error("redis down");
    };
    await expect(channel.deliver(makeSub(), makeUpdate())).rejects.toThrow(
      "redis down",
    );
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "duplicate",
    });
    expect(calls.filter((c) => c.method === "post")).toHaveLength(1);
  });

  test("a claim left by a worker that died before posting is retried, not reported delivered", async () => {
    const { channel, calls, store } = channelWith();
    await store.reserveDelivery(REPORT, 1, 100, "died");
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "failed",
      code: "in_flight",
    });
    expect(calls).toHaveLength(0);
    // the claim expires in Redis; a release stands in for that here
    await store.releaseDelivery(REPORT, 1, 100, "died");
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "delivered",
    });
  });

  test("no bot token, or no channel, is reported without a post", async () => {
    const { channel, calls } = channelWith({ token: null });
    expect(await channel.deliver(makeSub(), makeUpdate())).toEqual({
      status: "no_token",
    });
    expect(
      await channel.deliver(
        makeSub({ slackChannelId: undefined }),
        makeUpdate(),
      ),
    ).toEqual({ status: "invalid", reason: "missing_channel_or_team" });
    expect(calls).toHaveLength(0);
  });
});
