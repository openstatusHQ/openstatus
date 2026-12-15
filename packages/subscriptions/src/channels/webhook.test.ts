import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";

import { webhookPayloadSchema } from "../payload";
import type { PageUpdate, Subscription } from "../types";
import { WebhookSendError, isRetryableWebhookError } from "./retry";
import {
  buildGenericPayload,
  buildTestPayload,
  detectWebhookFlavor,
  sendTestWebhookRequest,
  sendWebhookDelivery,
  sendWebhookNotifications,
  sendWebhookVerification,
  validateWebhookConfig,
} from "./webhook";

const SLACK_URL = "https://hooks.slack.com/services/T1/B1/XXX";
const DISCORD_URL = "https://discord.com/api/webhooks/1/xxx";
const TEAMS_WORKFLOWS_URL =
  "https://prod-123.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke";
const TEAMS_LEGACY_URL =
  "https://acme.webhook.office.com/webhookb2/abc@def/IncomingWebhook/xyz/pid";

let fetchMock: MockInstance;

function setFetch(
  impl: (
    input: Request | string | URL,
    init?: RequestInit,
  ) => Promise<Response>,
) {
  fetchMock?.mockRestore();
  fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(impl);
}

function resolveFetch(response: Response) {
  setFetch(() => Promise.resolve(response));
}

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 1,
    pageId: 1,
    pageName: "Test Page",
    pageSlug: "test",
    channelType: "webhook",
    webhookUrl: SLACK_URL,
    token: "token-123",
    componentIds: [],
    ...overrides,
  };
}

function makeUpdate(overrides: Partial<PageUpdate> = {}): PageUpdate {
  return {
    id: 1,
    pageId: 1,
    title: "Test Incident",
    status: "investigating",
    message: "We are investigating.",
    pageComponentIds: [],
    pageComponents: ["API", "Database"],
    date: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 200 })),
    );
});

afterEach(() => {
  fetchMock.mockRestore();
});

// ─── validateWebhookConfig ────────────────────────────────────────────────────

describe("validateWebhookConfig", () => {
  test("returns valid for an empty config", async () => {
    const result = await validateWebhookConfig({});
    expect(result.valid).toBe(true);
  });

  test("returns valid with optional headers and secret", async () => {
    const result = await validateWebhookConfig({
      headers: [{ key: "Authorization", value: "Bearer token" }],
      secret: "my-secret",
    });
    expect(result.valid).toBe(true);
  });

  test("returns invalid when a header is missing a key", async () => {
    const result = await validateWebhookConfig({
      headers: [{ key: "", value: "v" }], // key must be min length 1
    });
    expect(result.valid).toBe(false);
  });

  test("returns invalid for a non-object value", async () => {
    const result = await validateWebhookConfig("not-an-object");
    expect(result.valid).toBe(false);
    expect(result.error).toBeDefined();
  });

  test("returns valid with only headers", async () => {
    const result = await validateWebhookConfig({ headers: [] });
    expect(result.valid).toBe(true);
  });
});

// ─── sendWebhookVerification ──────────────────────────────────────────────────

describe("sendWebhookVerification", () => {
  test("throws when subscription has no webhookUrl", async () => {
    const sub = makeSub({ webhookUrl: undefined });
    await expect(
      sendWebhookVerification(sub, "https://example.com/verify/token"),
    ).rejects.toThrow("Webhook URL is required");
  });

  test("resolves when fetch returns 200", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub();
    await expect(
      sendWebhookVerification(sub, "https://example.com/verify/abc"),
    ).resolves.toBeUndefined();
  });

  test("throws when fetch returns a non-ok status", async () => {
    resolveFetch(
      new Response(null, { status: 500, statusText: "Server Error" }),
    );
    const sub = makeSub();
    await expect(
      sendWebhookVerification(sub, "https://example.com/verify/abc"),
    ).rejects.toThrow("Webhook verification failed: 500");
  });

  test("posts to the correct URL with the expected payload", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      token: "my-token",
      webhookUrl: "https://hooks.example.com/sub",
    });
    await sendWebhookVerification(sub, "https://example.com/verify/my-token");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://hooks.example.com/sub");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("verification");
    expect(body.token).toBe("my-token");
    expect(body.verifyUrl).toBe("https://example.com/verify/my-token");
  });
});

// ─── sendWebhookNotifications ─────────────────────────────────────────────────

describe("sendWebhookNotifications", () => {
  test("skips subscriptions without a webhookUrl", async () => {
    const sub = makeSub({ webhookUrl: undefined });
    await sendWebhookNotifications([sub], makeUpdate());
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  test("sends a POST request to each webhook URL", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub1 = makeSub({
      webhookUrl: "https://hooks.slack.com/services/T1/B1/aaa",
    });
    const sub2 = makeSub({
      webhookUrl: "https://hooks.slack.com/services/T2/B2/bbb",
    });

    await sendWebhookNotifications([sub1, sub2], makeUpdate());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls).toContain("https://hooks.slack.com/services/T1/B1/aaa");
    expect(urls).toContain("https://hooks.slack.com/services/T2/B2/bbb");
  });

  test("sends a generic JSON payload to non-Slack/Discord URLs", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const generic = makeSub({
      id: 101,
      webhookUrl: "https://example.com/webhook",
    });
    const slack = makeSub({ id: 102, webhookUrl: SLACK_URL });

    await sendWebhookNotifications(
      [generic, slack],
      makeUpdate({ updateId: 42 }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const byUrl = new Map<string, any>(
      fetchMock.mock.calls.map((c) => {
        const [url, init] = c as [string, RequestInit];
        return [url, JSON.parse(init.body as string)];
      }),
    );
    expect(byUrl.get("https://example.com/webhook").type).toBe("status_report");
    expect(byUrl.get(SLACK_URL).attachments).toBeDefined();
  });

  test("the status_report body sent over the wire satisfies webhookPayloadSchema (v1)", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({ webhookUrl: "https://example.com/webhook" });

    await sendWebhookNotifications(
      [sub],
      makeUpdate({
        status: "investigating",
        updateId: 42,
        componentsWithImpact: [
          { id: 7, name: "API", impact: "partial_outage" },
        ],
      }),
    );

    const [, init] = fetchMock.mock.calls[0];
    const sentBody = JSON.parse(init?.body as string);
    const result = webhookPayloadSchema.safeParse(sentBody);
    expect(result.success).toBe(true);
  });

  test("the maintenance body sent over the wire satisfies webhookPayloadSchema (v1)", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({ webhookUrl: "https://example.com/webhook" });

    await sendWebhookNotifications(
      [sub],
      makeUpdate({
        status: "maintenance",
        startsAt: "2026-04-22T02:00:00Z",
        endsAt: "2026-04-22T03:00:00Z",
        pageComponentsWithId: [{ id: 7, name: "API" }],
      }),
    );

    const [, init] = fetchMock.mock.calls[0];
    const sentBody = JSON.parse(init?.body as string);
    const result = webhookPayloadSchema.safeParse(sentBody);
    expect(result.success).toBe(true);
  });

  test("applies custom headers from channelConfig", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      channelConfig: JSON.stringify({
        headers: [{ key: "X-Custom-Header", value: "my-value" }],
      }),
    });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Custom-Header"]).toBe("my-value");
  });

  test("continues sending to remaining webhooks when one keeps failing", async () => {
    const failUrl = "https://hooks.slack.com/services/T1/B1/fail";
    setFetch((input) =>
      String(input) === failUrl
        ? Promise.reject(new Error("Network error"))
        : Promise.resolve(new Response(null, { status: 200 })),
    );

    const sub1 = makeSub({ webhookUrl: failUrl });
    const sub2 = makeSub({
      webhookUrl: "https://hooks.slack.com/services/T2/B2/succeed",
    });

    await expect(
      sendWebhookNotifications([sub1, sub2], makeUpdate()),
    ).resolves.toBeUndefined();

    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls).toContain("https://hooks.slack.com/services/T2/B2/succeed");
  });

  test("retries transient failures then succeeds", async () => {
    let attempts = 0;
    setFetch(() => {
      attempts += 1;
      return Promise.resolve(
        attempts < 3
          ? new Response(null, {
              status: 503,
              statusText: "Service Unavailable",
            })
          : new Response(null, { status: 200 }),
      );
    });

    await expect(
      sendWebhookNotifications([makeSub()], makeUpdate()),
    ).resolves.toBeUndefined();

    expect(attempts).toBe(3);
  });

  test("does not retry non-retryable 4xx responses", async () => {
    resolveFetch(
      new Response(null, { status: 400, statusText: "Bad Request" }),
    );

    await sendWebhookNotifications([makeSub()], makeUpdate());

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// ─── detectWebhookFlavor ──────────────────────────────────────────────────────

describe("detectWebhookFlavor", () => {
  test("detects Slack incoming webhook URLs", () => {
    expect(
      detectWebhookFlavor("https://hooks.slack.com/services/T00/B00/XXX"),
    ).toBe("slack");
  });

  test("detects Discord webhook URLs", () => {
    expect(
      detectWebhookFlavor("https://discord.com/api/webhooks/123/abc"),
    ).toBe("discord");
  });

  test("falls back to generic for unknown hosts", () => {
    expect(detectWebhookFlavor("https://example.com/webhook")).toBe("generic");
  });

  test("detects Teams Workflows URLs on *.logic.azure.com", () => {
    expect(detectWebhookFlavor(TEAMS_WORKFLOWS_URL)).toBe("teams");
  });

  test("detects legacy Office connector URLs on *.webhook.office.com", () => {
    expect(detectWebhookFlavor(TEAMS_LEGACY_URL)).toBe("teams");
  });

  test("detects Power Automate URLs on *.powerplatform.com", () => {
    expect(
      detectWebhookFlavor(
        "https://default-abc.flow.europe.powerplatform.com/manual/paths/invoke",
      ),
    ).toBe("teams");
  });

  test("does not misclassify URLs that merely contain a Teams host as a path segment", () => {
    expect(
      detectWebhookFlavor("https://example.com/proxy?to=webhook.office.com"),
    ).toBe("generic");
  });

  test("falls back to generic for malformed URLs", () => {
    expect(detectWebhookFlavor("not-a-url")).toBe("generic");
  });
});

// ─── flavor-specific notification payloads ────────────────────────────────────

describe("sendWebhookNotifications (flavor detection)", () => {
  test("emits Slack blocks payload for hooks.slack.com URLs", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({ webhookUrl: SLACK_URL });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.attachments).toBeDefined();
    expect(body.attachments[0].blocks).toBeInstanceOf(Array);
  });

  test("emits Discord embed payload for discord.com URLs", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({ webhookUrl: DISCORD_URL });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.embeds).toBeInstanceOf(Array);
    expect(body.embeds[0].title).toBe("Test Incident");
  });

  test("Slack payload includes manage/unsubscribe links", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      token: "tok-123",
      pageSlug: "demo",
    });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const stringified = init?.body as string;
    expect(stringified).toContain("https://demo.openstatus.dev/manage/tok-123");
    expect(stringified).toContain(
      "https://demo.openstatus.dev/unsubscribe/tok-123",
    );
  });

  test("Slack payload uses custom domain when present", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      token: "tok-123",
      customDomain: "status.partner.com",
    });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const stringified = init?.body as string;
    expect(stringified).toContain("https://status.partner.com/manage/tok-123");
  });

  test("Slack payload links to the event details and the page origin", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({ pageSlug: "demo", pageName: "Demo" });

    await sendWebhookNotifications([sub], makeUpdate({ id: 99 }));

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    const stringified = init?.body as string;
    // title stays in a plain_text header block
    expect(body.attachments[0].blocks[0]).toMatchObject({
      type: "header",
      text: { type: "plain_text", text: "Test Incident" },
    });
    expect(stringified).toContain(
      "<https://demo.openstatus.dev/events/report/99|View details>",
    );
    expect(stringified).toContain("<https://demo.openstatus.dev|Demo>");
  });

  test("Discord embed url points at the event; maintenance uses the maintenance path", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      webhookUrl: DISCORD_URL,
      pageSlug: "demo",
      pageName: "Demo",
    });

    await sendWebhookNotifications(
      [sub],
      makeUpdate({ id: 7, status: "maintenance" }),
    );

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.embeds[0].url).toBe(
      "https://demo.openstatus.dev/events/maintenance/7",
    );
    expect(body.embeds[0].fields[1].value).toBe(
      "[Demo](https://demo.openstatus.dev)",
    );
  });

  test("emits Teams Adaptive Card envelope for Teams URLs", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      webhookUrl: TEAMS_WORKFLOWS_URL,
      pageSlug: "demo",
      pageName: "Demo",
    });

    await sendWebhookNotifications([sub], makeUpdate({ id: 42 }));

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("message");
    expect(body.attachments[0].contentType).toBe(
      "application/vnd.microsoft.card.adaptive",
    );
    const card = body.attachments[0].content;
    expect(card.type).toBe("AdaptiveCard");
    expect(card.version).toBe("1.5");
    expect(card.body[0]).toMatchObject({
      type: "Container",
      style: "attention", // "investigating" → red → attention
      items: [
        {
          type: "TextBlock",
          text: "Test Incident",
          weight: "Bolder",
        },
      ],
    });
    expect(card.actions[0]).toMatchObject({
      type: "Action.OpenUrl",
      title: "View details",
      url: "https://demo.openstatus.dev/events/report/42",
    });
  });

  test("Teams payload includes manage/unsubscribe links in a TextBlock", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      webhookUrl: TEAMS_LEGACY_URL,
      token: "tok-123",
      pageSlug: "demo",
    });

    await sendWebhookNotifications([sub], makeUpdate());

    const [, init] = fetchMock.mock.calls[0];
    const stringified = init?.body as string;
    expect(stringified).toContain(
      "[Manage](https://demo.openstatus.dev/manage/tok-123)",
    );
    expect(stringified).toContain(
      "[Unsubscribe](https://demo.openstatus.dev/unsubscribe/tok-123)",
    );
  });

  test("Teams payload uses the maintenance deep-link and a blue/accent header for maintenance", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const sub = makeSub({
      webhookUrl: TEAMS_WORKFLOWS_URL,
      pageSlug: "demo",
    });

    await sendWebhookNotifications(
      [sub],
      makeUpdate({ id: 7, status: "maintenance" }),
    );

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    const card = body.attachments[0].content;
    expect(card.body[0].style).toBe("accent");
    expect(card.actions[0].url).toBe(
      "https://demo.openstatus.dev/events/maintenance/7",
    );
  });
});

// ─── buildGenericPayload (staged, not yet reachable in production) ────────────

describe("buildGenericPayload", () => {
  const links = {
    manageUrl: "https://demo.openstatus.dev/manage/tok-1",
    unsubscribeUrl: "https://demo.openstatus.dev/unsubscribe/tok-1",
  };

  test("status_report shape", () => {
    const sub = makeSub({ pageId: 42, pageName: "Acme", pageSlug: "acme" });
    const update = makeUpdate({
      id: 12,
      title: "API degraded",
      status: "investigating",
      message: "Looking into it.",
      date: "2026-04-21T09:59:58Z",
      updateId: 42,
      componentsWithImpact: [
        { id: 7, name: "API", impact: "major_outage" },
        {
          id: 8,
          name: "Dashboard",
          impact: "degraded_performance",
        },
      ],
    });

    const payload = buildGenericPayload(update, sub, links) as {
      version: string;
      type: string;
      data: { status_report: Record<string, unknown> };
      subscription: { manage_url: string; unsubscribe_url: string };
    };

    expect(payload.version).toBe("1");
    expect(payload.type).toBe("status_report");
    expect(payload.data.status_report).toMatchObject({
      id: 12,
      title: "API degraded",
      url: "https://acme.openstatus.dev/events/report/12",
      update: {
        id: 42,
        status: "investigating",
        message: "Looking into it.",
        occurred_at: "2026-04-21T09:59:58Z",
      },
      page: {
        id: 42,
        name: "Acme",
        slug: "acme",
        url: "https://acme.openstatus.dev",
      },
      components: [
        { id: 7, name: "API", impact: "major_outage" },
        {
          id: 8,
          name: "Dashboard",
          impact: "degraded_performance",
        },
      ],
    });
    expect(payload.subscription).toEqual({
      manage_url: links.manageUrl,
      unsubscribe_url: links.unsubscribeUrl,
    });
  });

  test("maintenance shape (no status field, includes starts_at/ends_at)", () => {
    const sub = makeSub({ pageId: 42, pageName: "Acme", pageSlug: "acme" });
    const update = makeUpdate({
      id: 17,
      title: "DB upgrade",
      status: "maintenance",
      message: "Rolling primary.",
      startsAt: "2026-04-22T02:00:00Z",
      endsAt: "2026-04-22T03:00:00Z",
      pageComponentsWithId: [{ id: 7, name: "API" }],
    });

    const payload = buildGenericPayload(update, sub, links) as {
      version: string;
      type: string;
      data: { maintenance: Record<string, unknown> };
    };

    expect(payload.version).toBe("1");
    expect(payload.type).toBe("maintenance");
    expect(payload.data.maintenance).toMatchObject({
      id: 17,
      title: "DB upgrade",
      url: "https://acme.openstatus.dev/events/maintenance/17",
      message: "Rolling primary.",
      starts_at: "2026-04-22T02:00:00Z",
      ends_at: "2026-04-22T03:00:00Z",
      page: {
        id: 42,
        name: "Acme",
        slug: "acme",
        url: "https://acme.openstatus.dev",
      },
      // maintenance has no per-component impact: falls back to operational
      components: [{ id: 7, name: "API", impact: "operational" }],
    });
    expect(payload.data.maintenance).not.toHaveProperty("status");
  });

  test("output satisfies the canonical webhookPayloadSchema contract", () => {
    const sub = makeSub({ pageId: 42, pageName: "Acme", pageSlug: "acme" });
    const report = buildGenericPayload(
      makeUpdate({
        id: 12,
        status: "investigating",
        updateId: 42,
        componentsWithImpact: [
          { id: 7, name: "API", impact: "partial_outage" },
        ],
      }),
      sub,
      links,
    );
    const maintenance = buildGenericPayload(
      makeUpdate({
        id: 17,
        status: "maintenance",
        startsAt: "2026-04-22T02:00:00Z",
        endsAt: "2026-04-22T03:00:00Z",
        pageComponentsWithId: [{ id: 7, name: "API" }],
      }),
      sub,
      links,
    );

    expect(webhookPayloadSchema.safeParse(report).success).toBe(true);
    expect(webhookPayloadSchema.safeParse(maintenance).success).toBe(true);
  });
});

// ─── buildTestPayload ─────────────────────────────────────────────────────────

describe("buildTestPayload", () => {
  test("Slack flavor returns attachments with blocks", () => {
    const payload = buildTestPayload("slack") as { attachments: unknown[] };
    expect(payload.attachments).toBeInstanceOf(Array);
  });

  test("Discord flavor returns embeds", () => {
    const payload = buildTestPayload("discord") as { embeds: unknown[] };
    expect(payload.embeds).toBeInstanceOf(Array);
  });

  test("Teams flavor returns an Adaptive Card wrapped in a Teams message envelope", () => {
    const payload = buildTestPayload("teams") as {
      type: string;
      attachments: {
        contentType: string;
        content: { type: string; version: string };
      }[];
    };
    expect(payload.type).toBe("message");
    expect(payload.attachments[0].contentType).toBe(
      "application/vnd.microsoft.card.adaptive",
    );
    expect(payload.attachments[0].content.type).toBe("AdaptiveCard");
    expect(payload.attachments[0].content.version).toBe("1.5");
  });

  test("generic flavor returns enveloped type='test' JSON", () => {
    const payload = buildTestPayload("generic") as {
      version: string;
      type: string;
      data: { test: { message: string; timestamp: string } };
    };
    expect(payload.version).toBe("1");
    expect(payload.type).toBe("test");
    expect(typeof payload.data.test.message).toBe("string");
    expect(typeof payload.data.test.timestamp).toBe("string");
  });

  test("generic output satisfies the canonical webhookPayloadSchema contract", () => {
    expect(
      webhookPayloadSchema.safeParse(buildTestPayload("generic")).success,
    ).toBe(true);
  });
});

// ─── sendTestWebhookRequest ───────────────────────────────────────────────────

describe("sendTestWebhookRequest", () => {
  test("POSTs flavor-appropriate payload", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    await sendTestWebhookRequest({
      url: "https://example.com/hook",
      flavor: "generic",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.com/hook");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("test");
  });

  test("throws on non-2xx response", async () => {
    resolveFetch(new Response(null, { status: 404, statusText: "Not Found" }));
    await expect(
      sendTestWebhookRequest({
        url: "https://example.com/hook",
        flavor: "generic",
      }),
    ).rejects.toThrow(/Test webhook failed: 404/);
  });

  test("passes custom headers", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    await sendTestWebhookRequest({
      url: "https://example.com/hook",
      flavor: "generic",
      headers: { "X-Custom": "abc" },
    });

    const [, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Custom"]).toBe("abc");
  });
});

describe("sendWebhookDelivery", () => {
  const GENERIC_URL = "https://hooks.example.com/secret/path";

  async function rejection(
    promise: Promise<unknown>,
  ): Promise<WebhookSendError> {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(WebhookSendError);
    return error as WebhookSendError;
  }

  test("posts once with the idempotency key and the subscriber's headers", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    await sendWebhookDelivery({
      subscription: makeSub({
        webhookUrl: GENERIC_URL,
        channelConfig: JSON.stringify({
          headers: [{ key: "X-Token", value: "t" }],
        }),
      }),
      pageUpdate: makeUpdate({ updateId: 5 }),
      idempotencyKey: "status_report_update:5:sub:1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(GENERIC_URL);
    expect(init.headers).toMatchObject({
      "Idempotency-Key": "status_report_update:5:sub:1",
      "X-Token": "t",
    });
  });

  test.each([
    [500, true],
    [429, true],
    [404, false],
    [400, false],
  ])("HTTP %i fails once, retryable: %s", async (status, retryable) => {
    resolveFetch(new Response(null, { status }));
    const error = await rejection(
      sendWebhookDelivery({
        subscription: makeSub({ webhookUrl: GENERIC_URL }),
        pageUpdate: makeUpdate({ updateId: 5 }),
        idempotencyKey: "k",
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error.httpStatus).toBe(status);
    expect(isRetryableWebhookError(error)).toBe(retryable);
    expect(error.message).not.toContain("hooks.example.com");
  });

  test("a network error is retryable and its message holds no URL", async () => {
    setFetch(() =>
      Promise.reject(new TypeError(`fetch failed ${GENERIC_URL}`)),
    );
    const error = await rejection(
      sendWebhookDelivery({
        subscription: makeSub({ webhookUrl: GENERIC_URL }),
        pageUpdate: makeUpdate({ updateId: 5 }),
        idempotencyKey: "k",
      }),
    );
    expect(isRetryableWebhookError(error)).toBe(true);
    expect(error.message).toBe("Webhook request failed");
  });

  test("a private URL is never fetched and is not retryable", async () => {
    resolveFetch(new Response(null, { status: 200 }));
    const error = await rejection(
      sendWebhookDelivery({
        subscription: makeSub({ webhookUrl: "http://127.0.0.1/hook" }),
        pageUpdate: makeUpdate({ updateId: 5 }),
        idempotencyKey: "k",
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isRetryableWebhookError(error)).toBe(false);
  });

  test("an aborted signal fails the request", async () => {
    setFetch((_url, init) =>
      init?.signal?.aborted
        ? Promise.reject(init.signal.reason)
        : Promise.resolve(new Response(null, { status: 200 })),
    );
    const controller = new AbortController();
    controller.abort();
    const error = await rejection(
      sendWebhookDelivery({
        subscription: makeSub({ webhookUrl: GENERIC_URL }),
        pageUpdate: makeUpdate({ updateId: 5 }),
        idempotencyKey: "k",
        signal: controller.signal,
      }),
    );
    expect(isRetryableWebhookError(error)).toBe(true);
  });
});
