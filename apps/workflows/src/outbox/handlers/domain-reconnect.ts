import { getLogger } from "@logtape/logtape";
import type { DeadEntry, Handler, Outbox } from "@openstatus/outbox";
import {
  type DomainReconnectPayload,
  domainReconnect,
  reconnectCustomDomain,
} from "@openstatus/services/workspace";
import * as Sentry from "@sentry/node";

import { env } from "../../env";

const otelLogger = getLogger(["workflow-otel"]);
const logger = getLogger(["workflow", "outbox", "domain-reconnect"]);

const VERCEL_API_ORIGIN = "https://api.vercel.com";

/** Vercel will not hand this domain to our project, however often we ask. */
export class DomainRefusedError extends Error {}

/** Codes of a refusal a retry cannot change. */
const PERMANENT_CODES = new Set([
  "forbidden",
  "domain_taken",
  "invalid_domain",
]);

export type VercelDomainConfig = {
  token: string;
  projectId: string;
  teamId: string;
};

/**
 * Adds a domain to the status-page project. A domain already on the project
 * counts as added, whatever the refusal says: a release that failed leaves it
 * there. Throws `DomainRefusedError` for a refusal that will not change, and a
 * plain error (a retry) for everything else, missing credentials included.
 */
export function createVercelDomainAttach(
  config: VercelDomainConfig,
  fetchImpl: typeof fetch = fetch,
) {
  return async function attach(
    domain: string,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!config.token || !config.projectId || !config.teamId) {
      throw new Error("Vercel credentials are not configured");
    }
    const headers = {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    };
    const domains = `${VERCEL_API_ORIGIN}/v9/projects/${encodeURIComponent(config.projectId)}/domains`;
    const team = `teamId=${encodeURIComponent(config.teamId)}`;

    const added = await fetchImpl(`${domains}?${team}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: domain }),
      signal,
    });
    if (added.ok) {
      // An unread body holds on to its connection.
      await added.body?.cancel();
      return;
    }
    const body = await added.json().catch(() => ({}));
    const code: string | undefined = body?.error?.code;

    const existing = await fetchImpl(
      `${domains}/${encodeURIComponent(domain)}?${team}`,
      { headers, signal },
    );
    await existing.body?.cancel();
    if (existing.ok) return;

    const message = `Vercel refused the domain: ${code ?? `HTTP ${added.status}`}`;
    if (code && PERMANENT_CODES.has(code))
      throw new DomainRefusedError(message);
    throw new Error(message);
  };
}

export type DomainReconnectHandlerDeps = {
  reconnect: typeof reconnectCustomDomain;
  attach: (domain: string, signal?: AbortSignal) => Promise<void>;
  reportDead: (entries: DeadEntry<unknown>[]) => void;
};

/** One Sentry event per dead row: each is a customer's status page off its domain. */
export function reportDomainReconnectDeadToSentry(
  entries: DeadEntry<unknown>[],
): void {
  for (const { row, error } of entries) {
    logger.error("Custom domain reconnect dead-lettered", {
      outbox_id: row.id,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      attempts: row.attempts,
      error_message: error,
    });
    Sentry.captureException(
      new Error(`Custom domain reconnect dead-lettered: ${error}`),
      {
        tags: {
          kind: domainReconnect.kind,
          workspace_id:
            row.workspaceId === null ? "none" : String(row.workspaceId),
        },
        extra: {
          outbox_id: row.id,
          subject_key: row.subjectKey,
          attempts: row.attempts,
        },
      },
    );
  }
}

export const defaultDomainReconnectHandlerDeps: DomainReconnectHandlerDeps = {
  reconnect: reconnectCustomDomain,
  attach: createVercelDomainAttach({
    token: env().VERCEL_AUTH_BEARER_TOKEN,
    projectId: env().PROJECT_ID_VERCEL,
    teamId: env().TEAM_ID_VERCEL,
  }),
  reportDead: reportDomainReconnectDeadToSentry,
};

/**
 * Gives a page back the custom domain its workspace's downgrade cleared. A
 * throw retries with the kind's backoff until the deadline, then the row is a
 * dead letter; a refusal that cannot change is one at once.
 */
export function createDomainReconnectHandler(
  deps: DomainReconnectHandlerDeps = defaultDomainReconnectHandlerDeps,
): Handler<DomainReconnectPayload> {
  return {
    timeoutMs: 30_000,
    async deliver(row, _deps, ctx) {
      const { pageId, domain } = row.payload;
      if (row.workspaceId === null) {
        return { status: "dead", error: "row has no workspace" };
      }
      try {
        const result = await deps.reconnect({
          input: { workspaceId: row.workspaceId, pageId, domain },
          attach: (name) => deps.attach(name, ctx.signal),
        });
        otelLogger.info("Custom domain reconnect settled", {
          workspace_id: row.workspaceId,
          page_id: pageId,
          status: result.status,
          ...(result.status === "skipped" && { reason: result.reason }),
        });
        return result.status === "skipped"
          ? { status: "skipped", reason: result.reason }
          : { status: "delivered" };
      } catch (error) {
        if (error instanceof DomainRefusedError) {
          return { status: "dead", error: error.message };
        }
        logger.warn("Custom domain reconnect failed, will retry", {
          outbox_id: row.id,
          workspace_id: row.workspaceId,
          page_id: pageId,
          attempts: row.attempts,
          error_message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    onDead: (entries) => deps.reportDead(entries),
  };
}

export type DomainReconnectOutbox = Pick<Outbox<"domains">, "handle">;

export function attachDomainReconnectHandler(
  outbox: DomainReconnectOutbox,
  deps: DomainReconnectHandlerDeps = defaultDomainReconnectHandlerDeps,
): void {
  outbox.handle(domainReconnect, createDomainReconnectHandler(deps));
}
