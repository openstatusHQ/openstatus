import { Code, ConnectError, type ServiceImpl } from "@connectrpc/connect";
import type { DraftService } from "@openstatus/proto/draft/v1";
import {
  discardDraft,
  getDraft,
  listDrafts,
  publishDraft,
  updateDraft,
} from "@openstatus/services/draft";

import { pageOf, toConnectError, toServiceCtx } from "../../adapter";
import { getRpcContext } from "../../interceptors";
import { parseDate, parseId } from "../../parse";
import { draftToProto, parseDraftId, protoStatusToDb } from "./converters";

function parseInputJson(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ConnectError(
      "input_json is not valid JSON",
      Code.InvalidArgument,
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConnectError(
      "input_json must be a JSON object",
      Code.InvalidArgument,
    );
  }
  return parsed as Record<string, unknown>;
}

export const draftServiceImpl: ServiceImpl<typeof DraftService> = {
  async listDrafts(req, ctx) {
    try {
      const { items, totalSize } = await listDrafts({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          statuses:
            req.statuses.length > 0
              ? req.statuses.map(protoStatusToDb)
              : ["pending"],
          subjectType: req.subjectType as
            | "status_report"
            | "maintenance"
            | undefined,
          subjectId:
            req.subjectId !== undefined && req.subjectId !== ""
              ? parseId(
                  req.subjectId,
                  () =>
                    new ConnectError(
                      `Invalid subject id: "${req.subjectId}"`,
                      Code.InvalidArgument,
                    ),
                )
              : undefined,
          ...pageOf(req),
        },
      });
      return { drafts: items.map(draftToProto), totalSize };
    } catch (err) {
      toConnectError(err);
    }
  },

  async getDraft(req, ctx) {
    try {
      const row = await getDraft({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseDraftId(req.id) },
      });
      return { draft: draftToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async updateDraft(req, ctx) {
    try {
      if (
        req.inputJson === undefined &&
        req.expiresAt === undefined &&
        req.subjectReviewed !== true
      ) {
        throw new ConnectError(
          "Send input_json, expires_at or subject_reviewed",
          Code.InvalidArgument,
        );
      }
      const row = await updateDraft({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          id: parseDraftId(req.id),
          input:
            req.inputJson !== undefined
              ? parseInputJson(req.inputJson)
              : undefined,
          expiresAt:
            req.expiresAt !== undefined
              ? parseDate(
                  req.expiresAt,
                  () =>
                    new ConnectError(
                      `Invalid expires_at: "${req.expiresAt}"`,
                      Code.InvalidArgument,
                    ),
                )
              : undefined,
          subjectReviewed: req.subjectReviewed,
          version: req.version,
        },
      });
      return { draft: draftToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async discardDraft(req, ctx) {
    try {
      const row = await discardDraft({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { id: parseDraftId(req.id), version: req.version },
      });
      return { draft: draftToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async publishDraft(req, ctx) {
    try {
      const published = await publishDraft({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          id: parseDraftId(req.id),
          version: req.version,
          notify: req.notify,
        },
      });
      return {
        draft: draftToProto(published.draft),
        notified: published.notified,
      };
    } catch (err) {
      toConnectError(err);
    }
  },
};
