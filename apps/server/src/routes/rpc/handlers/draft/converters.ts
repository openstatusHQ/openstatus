import { Code, ConnectError } from "@connectrpc/connect";
import { type Draft, DraftStatus } from "@openstatus/proto/draft/v1";
import { draftUrl } from "@openstatus/services/agent-tools";
import type { DraftView } from "@openstatus/services/draft";

import { parseId } from "../../parse";

const STATUS_TO_PROTO = {
  pending: DraftStatus.PENDING,
  published: DraftStatus.PUBLISHED,
  discarded: DraftStatus.DISCARDED,
} as const;

export function protoStatusToDb(
  status: DraftStatus,
): "pending" | "published" | "discarded" {
  switch (status) {
    case DraftStatus.PENDING:
      return "pending";
    case DraftStatus.PUBLISHED:
      return "published";
    case DraftStatus.DISCARDED:
      return "discarded";
    default:
      throw new ConnectError("Unknown draft status", Code.InvalidArgument);
  }
}

export function draftToProto(row: DraftView): Draft {
  return {
    $typeName: "openstatus.draft.v1.Draft" as const,
    id: String(row.id),
    verb: row.verb,
    status: STATUS_TO_PROTO[row.status],
    expired: row.expired,
    title: row.summary?.title ?? row.verb,
    text: row.summary?.text ?? "",
    inputJson: JSON.stringify(row.input),
    subjectType: row.subjectType ?? undefined,
    subjectId: row.subjectId !== null ? String(row.subjectId) : undefined,
    draftedBy: row.draftedBy,
    expiresAt: row.expiresAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString(),
    resultType: row.resultType ?? undefined,
    resultId: row.resultId !== null ? String(row.resultId) : undefined,
    url: draftUrl(row.id),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

export function parseDraftId(value: string): number {
  return parseId(
    value,
    () =>
      new ConnectError(`Invalid draft id: "${value}"`, Code.InvalidArgument),
  );
}
