import type { AlertSourcePreset } from "@openstatus/alert-adapter";
import { and, eq } from "@openstatus/db";
import {
  type AlertEvent,
  type AlertSource,
  type AlertSourceVerify,
  alertEvent,
  alertSource,
  selectWorkspaceSchema,
  workspace,
} from "@openstatus/db/src/schema";
import { enqueue } from "@openstatus/outbox";

import type { DB, ServiceContext } from "../context";
import { NotFoundError } from "../errors";
import { randomBase64Url } from "../oauth/crypto";
import { alertEventDedupKey, alertEventProcess, alertSourceKey } from "./kinds";

/** The source's actor; `userId` is its creator. */
export async function alertSourceContext(args: {
  source: AlertSource;
  db: DB;
}): Promise<ServiceContext> {
  const { source, db } = args;
  const row = await db
    .select()
    .from(workspace)
    .where(eq(workspace.id, source.workspaceId))
    .get();
  if (!row) throw new NotFoundError("workspace", source.workspaceId);
  return {
    workspace: selectWorkspaceSchema.parse(row),
    actor: {
      type: "alertSource",
      sourceId: source.id,
      userId: source.createdBy ?? undefined,
    },
    db,
  };
}

/** The mapping a source runs: its own, else its preset's; null until a webhook source has one. */
export function sourceMapping(
  source: Pick<AlertSource, "mapping">,
  preset: AlertSourcePreset,
) {
  return source.mapping ?? preset.mapping;
}

/**
 * The headers kept on an event: what processing and the log need. The verify
 * header is never kept in `header` mode, where its value is the secret.
 */
export function storedHeaders(
  source: Pick<AlertSource, "verify" | "mapping">,
  preset: AlertSourcePreset,
  headers: Record<string, string>,
): Record<string, string> {
  const names = new Set(["content-type", "user-agent"]);
  if (preset.deliveryIdHeader) names.add(preset.deliveryIdHeader);
  const verifyHeader = source.verify.header?.toLowerCase();
  if (source.verify.mode === "hmac" && verifyHeader) names.add(verifyHeader);
  const mapping = sourceMapping(source, preset);
  for (const match of JSON.stringify(mapping ?? {}).matchAll(
    /headers\.([\w-]+)/g,
  )) {
    names.add(match[1].toLowerCase());
  }
  if (source.verify.mode === "header" && verifyHeader) {
    names.delete(verifyHeader);
  }
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => names.has(name)),
  );
}

/**
 * Inserts an `accepted` event and enqueues its processing. `undefined` when
 * the source already has an event of that delivery id.
 */
export async function insertAcceptedEvent(
  tx: DB,
  values: Pick<
    AlertEvent,
    "workspaceId" | "sourceId" | "deliveryId" | "headers" | "body"
  > & { receivedAt?: Date },
): Promise<AlertEvent | undefined> {
  // target-less: the delivery id index is partial
  const created = await tx
    .insert(alertEvent)
    .values({ ...values, status: "accepted" })
    .onConflictDoNothing()
    .returning()
    .get();
  if (!created) return undefined;
  await enqueue(tx, alertEventProcess, {
    dedupKey: alertEventDedupKey(created.id),
    subjectKey: alertSourceKey(created.sourceId),
    orderingKey: alertSourceKey(created.sourceId),
    workspaceId: created.workspaceId,
    payload: { eventId: created.id },
  });
  return created;
}

export function lowerCaseHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
}

/** A source without its token and signing secret, as lists return it. */
export type PublicAlertSource = Omit<
  AlertSource,
  "token" | "previousToken" | "signingSecret"
>;

export function toPublicAlertSource(row: AlertSource): PublicAlertSource {
  const {
    token: _token,
    previousToken: _previousToken,
    signingSecret: _signingSecret,
    ...rest
  } = row;
  return rest;
}

/** URL-safe, 32 characters: the ingest token, and a generated signing secret. */
export function generateAlertSourceSecret(): string {
  return randomBase64Url(24);
}

/** `header` and `hmac` check the request against the signing secret. */
export function verifyNeedsSecret(verify: AlertSourceVerify): boolean {
  return verify.mode !== "token";
}

export async function getAlertSourceInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}): Promise<AlertSource> {
  const row = await args.tx
    .select()
    .from(alertSource)
    .where(
      and(
        eq(alertSource.id, args.id),
        eq(alertSource.workspaceId, args.workspaceId),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("alert_source", args.id);
  return row;
}
