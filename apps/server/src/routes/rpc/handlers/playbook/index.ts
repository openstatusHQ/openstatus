import type { ServiceImpl } from "@connectrpc/connect";
import type { PlaybookService } from "@openstatus/proto/playbook/v1";
import {
  createPlaybook,
  deletePlaybook,
  getPlaybook,
  listPlaybooks,
  updatePlaybook,
} from "@openstatus/services/playbook";

import { toConnectError, toServiceCtx } from "../../adapter";
import { getRpcContext } from "../../interceptors";
import { parseId } from "../../parse";
import { playbookSummaryToProto, playbookToProto } from "./converters";
import { playbookIdInvalidError, playbookNotFoundError } from "./errors";

// proto3 strings have no presence: the one left out of slug / id arrives empty
function toPlaybookRef(req: { slug: string; id: string }) {
  return req.id
    ? { id: parseId(req.id, () => playbookIdInvalidError(req.id)) }
    : { slug: req.slug };
}

export const playbookServiceImpl: ServiceImpl<typeof PlaybookService> = {
  async listPlaybooks(_req, ctx) {
    try {
      const rows = await listPlaybooks({
        ctx: toServiceCtx(getRpcContext(ctx)),
      });
      return { playbooks: rows.map(playbookSummaryToProto) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async getPlaybook(req, ctx) {
    try {
      const ref = toPlaybookRef(req);
      const row = await getPlaybook({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: ref,
      });
      if (!row) throw playbookNotFoundError(ref);
      return { playbook: playbookToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async createPlaybook(req, ctx) {
    try {
      const row = await createPlaybook({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          slug: req.slug,
          title: req.title,
          description: req.description,
          content: req.content,
          variables: req.variables,
        },
      });
      return { playbook: playbookToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async updatePlaybook(req, ctx) {
    try {
      const row = await updatePlaybook({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: {
          ...toPlaybookRef(req),
          title: req.title,
          description: req.description,
          content: req.content,
          variables: req.variables,
        },
      });
      return { playbook: playbookToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async deletePlaybook(req, ctx) {
    try {
      await deletePlaybook({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: toPlaybookRef(req),
      });
      return { success: true };
    } catch (err) {
      toConnectError(err);
    }
  },
};
