import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { MAILKITE_SEND_URL, MailKiteClient } from "./mailkite-client";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeClient(handler: (...args: unknown[]) => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  return {
    client: new MailKiteClient({
      apiKey: "mk_test_secret",
      fetch: fetchMock as typeof fetch,
    }),
    fetchMock,
  };
}

function requestParts(fetchMock: ReturnType<typeof vi.fn>, call = 0) {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  return {
    url,
    init,
    headers: init.headers as Record<string, string>,
    body: JSON.parse(init.body as string) as Record<string, unknown>,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MailKiteClient.emails.send", () => {
  test("maps payload and auth to POST /v1/send and returns id/status", async () => {
    const { client, fetchMock } = makeClient(async () =>
      jsonResponse({ id: "msg_123", status: "queued" }, 202),
    );

    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: ["user@example.com", "other@example.com"],
      subject: "Status update",
      html: "<p>All good</p>",
      text: "All good",
      replyTo: "support@example.com",
      cc: "cc@example.com",
      bcc: ["bcc@example.com"],
      headers: { "X-Trace": "abc" },
      attachments: [
        {
          filename: "note.txt",
          content: "aGVsbG8=",
          contentType: "text/plain",
        },
      ],
      tags: [{ name: "kind", value: "update" }],
      scheduledAt: "2027-01-01T00:00:00.000Z",
    });

    expect(result).toEqual({
      data: { id: "msg_123", status: "queued" },
      error: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { url, init, headers, body } = requestParts(fetchMock);
    expect(url).toBe(MAILKITE_SEND_URL);
    expect(init.method).toBe("POST");
    expect(headers).toEqual({
      Authorization: "Bearer mk_test_secret",
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    expect(body).toEqual({
      from: "OpenStatus <notifications@example.com>",
      to: ["user@example.com", "other@example.com"],
      subject: "Status update",
      html: "<p>All good</p>",
      text: "All good",
      replyTo: "support@example.com",
      cc: "cc@example.com",
      bcc: ["bcc@example.com"],
      headers: { "X-Trace": "abc" },
      attachments: [
        {
          filename: "note.txt",
          content: "aGVsbG8=",
          contentType: "text/plain",
        },
      ],
    });
  });

  test("supports a single recipient and renders react payloads to html", async () => {
    const { client, fetchMock } = makeClient(async () =>
      jsonResponse({ id: "msg_react", status: "sent" }),
    );

    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Rendered",
      react: createElement("p", null, "Hello from React"),
    });

    expect(result).toEqual({
      data: { id: "msg_react", status: "sent" },
      error: null,
    });
    const { body } = requestParts(fetchMock);
    expect(body.to).toBe("user@example.com");
    expect(body.html).toContain("Hello from React");
  });

  test("ignores idempotency keys gracefully", async () => {
    const { client, fetchMock } = makeClient(async () =>
      jsonResponse({ id: "msg_idem", status: "queued" }, 202),
    );

    const result = await client.emails.send(
      {
        from: "OpenStatus <notifications@example.com>",
        to: "user@example.com",
        subject: "Idempotent",
        html: "<p>Hi</p>",
      },
      { idempotencyKey: "status-report-update:1:0", signal: undefined },
    );

    expect(result.error).toBeNull();
    const { headers } = requestParts(fetchMock);
    expect(headers["Idempotency-Key"]).toBeUndefined();
  });

  test("rejects an empty API key", () => {
    expect(() => new MailKiteClient({ apiKey: "  " })).toThrow(
      /MailKite API key is required/,
    );
  });
});

describe("MailKiteClient.batch.send", () => {
  test("sends one request per recipient and returns all ids in order", async () => {
    let call = 0;
    const { client, fetchMock } = makeClient(async () => {
      call += 1;
      return jsonResponse({ id: `msg_${call}`, status: "queued" }, 202);
    });

    const payloads = [
      {
        from: "OpenStatus <notifications@example.com>",
        to: "a@example.com",
        subject: "Hello",
        html: "<p>A</p>",
      },
      {
        from: "OpenStatus <notifications@example.com>",
        to: "b@example.com",
        subject: "Hello",
        html: "<p>B</p>",
      },
    ];
    const result = await client.batch.send(payloads);

    expect(result).toEqual({
      data: {
        data: [
          { id: "msg_1", status: "queued" },
          { id: "msg_2", status: "queued" },
        ],
      },
      error: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestParts(fetchMock, 0).body.to).toBe("a@example.com");
    expect(requestParts(fetchMock, 1).body.to).toBe("b@example.com");
  });

  test("surfaces an error and stops sending the remaining recipients", async () => {
    const { client, fetchMock } = makeClient(async (url, init) => {
      const body = JSON.parse((init as RequestInit).body as string) as {
        to: string;
      };
      if (body.to === "b@example.com") {
        return jsonResponse(
          { name: "invalid_from_address", message: "Domain not verified" },
          422,
        );
      }
      return jsonResponse({ id: "msg_a", status: "queued" }, 202);
    });

    const payload = {
      from: "OpenStatus <notifications@example.com>",
      subject: "Hello",
      html: "<p>Hi</p>",
    };
    const result = await client.batch.send([
      { ...payload, to: "a@example.com" },
      { ...payload, to: "b@example.com" },
      { ...payload, to: "c@example.com" },
    ]);

    expect(result).toEqual({
      data: null,
      error: {
        name: "invalid_from_address",
        message: "Domain not verified",
        statusCode: 422,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("does nothing for an empty batch", async () => {
    const { client, fetchMock } = makeClient(async () =>
      jsonResponse({ id: "unused" }),
    );
    expect(await client.batch.send([])).toEqual({
      data: { data: [] },
      error: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("MailKiteClient error mapping", () => {
  test("maps 422 validation errors", async () => {
    const { client } = makeClient(async () =>
      jsonResponse(
        {
          name: "validation_error",
          message: "The from domain is not verified",
        },
        422,
      ),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result).toEqual({
      data: null,
      error: {
        name: "validation_error",
        message: "The from domain is not verified",
        statusCode: 422,
      },
    });
  });

  test("maps nested error payloads", async () => {
    const { client } = makeClient(async () =>
      jsonResponse(
        {
          error: {
            name: "invalid_from_address",
            message: "Sender domain not verified",
          },
        },
        400,
      ),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result.error).toEqual({
      name: "invalid_from_address",
      message: "Sender domain not verified",
      statusCode: 400,
    });
  });

  test("maps 429 to rate_limit_exceeded so existing retries work", async () => {
    const { client } = makeClient(async () =>
      jsonResponse({ message: "Slow down" }, 429),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result.error).toEqual({
      name: "rate_limit_exceeded",
      message: "Slow down",
      statusCode: 429,
    });
  });

  test("maps 5xx responses to application_error with body name when present", async () => {
    const { client } = makeClient(async () =>
      jsonResponse({ message: "Upstream unavailable" }, 503),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result.error).toEqual({
      name: "application_error",
      message: "Upstream unavailable",
      statusCode: 503,
    });
  });

  test("keeps auth status codes from a JSON error body", async () => {
    const { client } = makeClient(async () =>
      jsonResponse({ error: "Missing API key" }, 401),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result.error).toEqual({
      name: "invalid_api_key",
      message: "Missing API key",
      statusCode: 401,
    });
  });

  test("maps network failures without leaking the API key", async () => {
    const { client } = makeClient(async () => {
      throw new Error("fetch failed");
    });
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result).toEqual({
      data: null,
      error: { name: "application_error", message: "fetch failed" },
    });
    expect(JSON.stringify(result)).not.toContain("mk_test_secret");
  });

  test("maps a 2xx without a JSON body to application_error", async () => {
    const { client } = makeClient(
      async () => new Response("not json", { status: 202 }),
    );
    const result = await client.emails.send({
      from: "OpenStatus <notifications@example.com>",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hi</p>",
    });
    expect(result).toEqual({
      data: null,
      error: {
        name: "application_error",
        message: "MailKite returned an invalid response (HTTP 202)",
        statusCode: 202,
      },
    });
  });
});
