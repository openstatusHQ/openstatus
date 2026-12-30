import type { ClaimedRow } from "@openstatus/outbox";
import {
  type DomainReconnectPayload,
  domainReconnect,
} from "@openstatus/services/workspace";
import { describe, expect, test, vi } from "vitest";

import {
  type DomainReconnectHandlerDeps,
  DomainRefusedError,
  attachDomainReconnectHandler,
  createDomainReconnectHandler,
  createVercelDomainAttach,
  reportDomainReconnectDeadToSentry,
} from "./domain-reconnect";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/node", () => sentry);

const ctx = { signal: new AbortController().signal };

const row: ClaimedRow<DomainReconnectPayload> = {
  id: 1,
  kind: domainReconnect.kind,
  dedupKey: "domain_reconnect:7:1",
  orderingKey: null,
  subjectKey: "page_domain:7",
  workspaceId: 3,
  payload: { pageId: 7, domain: "status.acme.test" },
  deliveryStatus: "pending",
  outcome: null,
  attempts: 1,
  nextAttemptAt: 0,
  deadlineAt: 0,
  lockedBy: "w",
  lockedUntil: 0,
  settledAt: null,
  lastError: null,
  createdAt: 0,
};

function handler(deps: Partial<DomainReconnectHandlerDeps> = {}) {
  return createDomainReconnectHandler({
    reconnect: vi.fn(async () => ({ status: "reconnected" as const })),
    attach: vi.fn(async () => {}),
    reportDead: vi.fn(),
    ...deps,
  });
}

describe("attachDomainReconnectHandler", () => {
  test("attaches the kind on the domains lane", () => {
    const outbox = { handle: vi.fn() };
    attachDomainReconnectHandler(outbox, {
      reconnect: vi.fn(),
      attach: vi.fn(),
      reportDead: vi.fn(),
    });
    expect(outbox.handle.mock.calls.map((c) => [c[0].kind, c[0].lane])).toEqual(
      [[domainReconnect.kind, "domains"]],
    );
  });
});

describe("domain reconnect", () => {
  test("a reconnected domain is delivered", async () => {
    const attach = vi.fn(async () => {});
    const reconnect: DomainReconnectHandlerDeps["reconnect"] = vi.fn(
      async (args) => {
        await args.attach("status.acme.test");
        return { status: "reconnected" as const };
      },
    );

    expect(
      await handler({ reconnect, attach }).deliver?.(row, undefined, ctx),
    ).toEqual({ status: "delivered" });
    expect(reconnect).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { workspaceId: 3, pageId: 7, domain: "status.acme.test" },
      }),
    );
    expect(attach).toHaveBeenCalledWith("status.acme.test", ctx.signal);
  });

  test("what changed since the restore is skipped with its reason", async () => {
    const reconnect = vi.fn(async () => ({
      status: "skipped" as const,
      reason: "page_has_domain" as const,
    }));
    expect(await handler({ reconnect }).deliver?.(row, undefined, ctx)).toEqual(
      {
        status: "skipped",
        reason: "page_has_domain",
      },
    );
  });

  test("a failure throws, so the row is retried", async () => {
    const reconnect = vi.fn(() => Promise.reject(new Error("HTTP 500")));
    await expect(
      handler({ reconnect }).deliver?.(row, undefined, ctx),
    ).rejects.toThrow("HTTP 500");
  });

  test("a refusal that cannot change is a dead letter at once", async () => {
    const reconnect = vi.fn(() =>
      Promise.reject(new DomainRefusedError("Vercel refused: domain_taken")),
    );
    expect(await handler({ reconnect }).deliver?.(row, undefined, ctx)).toEqual(
      {
        status: "dead",
        error: "Vercel refused: domain_taken",
      },
    );
  });

  test("dead letters are reported, one event per row", () => {
    sentry.captureException.mockClear();
    const reportDead = vi.fn(reportDomainReconnectDeadToSentry);
    handler({ reportDead }).onDead?.([
      { row, payload: row.payload, error: "deadline passed" },
    ]);
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect(sentry.captureException.mock.calls[0][1]).toMatchObject({
      tags: { kind: domainReconnect.kind, workspace_id: "3" },
    });
  });
});

describe("createVercelDomainAttach", () => {
  const config = { token: "t", projectId: "prj_1", teamId: "team_1" };
  const json = (body: unknown, status: number) =>
    Promise.resolve(Response.json(body, { status }));

  test("adds the domain to the project", async () => {
    const fetchImpl = vi.fn(() => json({}, 200));
    await createVercelDomainAttach(config, fetchImpl)("status.acme.test");

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      "https://api.vercel.com/v9/projects/prj_1/domains?teamId=team_1",
    );
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ name: "status.acme.test" }));
  });

  test.each(["domain_already_in_use", "something_new"])(
    "a domain still on the project counts as added, whatever the refusal (%s)",
    async (code) => {
      const fetchImpl = vi.fn((_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? json({ error: { code } }, 409)
          : json({ name: "status.acme.test" }, 200),
      );
      await expect(
        createVercelDomainAttach(
          config,
          fetchImpl as typeof fetch,
        )("status.acme.test"),
      ).resolves.toBeUndefined();
    },
  );

  test("a refusal that will not change is a DomainRefusedError", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? json({ error: { code: "domain_taken" } }, 403)
        : json({}, 404),
    );
    await expect(
      createVercelDomainAttach(
        config,
        fetchImpl as typeof fetch,
      )("status.acme.test"),
    ).rejects.toBeInstanceOf(DomainRefusedError);
  });

  test("any other refusal is a plain error, so it is retried", async () => {
    const fetchImpl = vi.fn(() => json({ error: { code: "internal" } }, 500));
    const attach = createVercelDomainAttach(config, fetchImpl as typeof fetch);
    const error = await attach("status.acme.test").catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(DomainRefusedError);
    expect(error.message).toContain("internal");
  });

  test("missing credentials fail before any request", async () => {
    const fetchImpl = vi.fn();
    await expect(
      createVercelDomainAttach(
        { ...config, token: "" },
        fetchImpl,
      )("status.acme.test"),
    ).rejects.toThrow("not configured");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
