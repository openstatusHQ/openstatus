import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Outbox kinds of the workspace lifecycle. Imported by the enqueue side (the
// restore here) and the delivery side (apps/workflows), so it imports nothing
// that cannot run on Edge.

const domainReconnectPayload = z.object({
  pageId: z.number().int(),
  domain: z.string().min(1),
});
export type DomainReconnectPayload = z.infer<typeof domainReconnectPayload>;

/**
 * One per custom domain a downgrade cleared and a resubscription gives back:
 * attach it on Vercel, then write it to the page. Retried for a day, slowly
 * enough to outlast an outage of the hosting API. The `domains` lane polls:
 * these rows are written by the Stripe webhook, outside workflows.
 */
export const domainReconnect = defineKind({
  kind: "workspace.domain_reconnect",
  lane: "domains",
  payload: domainReconnectPayload,
  deadlineSeconds: 24 * 60 * 60,
  retentionDays: 30,
  backoff: { baseSeconds: 30, capSeconds: 15 * 60 },
});

/** One row per page and grace period: a second restore finds none to consume. */
export function domainReconnectDedupKey(pageId: number, trimAt: Date): string {
  return `domain_reconnect:${pageId}:${Math.floor(trimAt.getTime() / 1000)}`;
}

export function pageDomainSubjectKey(pageId: number): string {
  return `page_domain:${pageId}`;
}
