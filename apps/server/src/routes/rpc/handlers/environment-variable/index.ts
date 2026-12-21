import type { ServiceImpl } from "@connectrpc/connect";
import type { EnvironmentVariableService } from "@openstatus/proto/environment_variable/v1";
import {
  createEnvironmentVariable,
  deleteEnvironmentVariable,
  getEnvironmentVariable,
  listEnvironmentVariables,
  updateEnvironmentVariable,
} from "@openstatus/services/environment-variable";

import { toConnectError, toServiceCtx } from "../../adapter";
import { getRpcContext } from "../../interceptors";
import { environmentVariableToProto } from "./converters";
import { environmentVariableNotFoundError } from "./errors";

export const environmentVariableServiceImpl: ServiceImpl<
  typeof EnvironmentVariableService
> = {
  async listEnvironmentVariables(_req, ctx) {
    try {
      const rows = await listEnvironmentVariables({
        ctx: toServiceCtx(getRpcContext(ctx)),
      });
      return { environmentVariables: rows.map(environmentVariableToProto) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async getEnvironmentVariable(req, ctx) {
    try {
      const row = await getEnvironmentVariable({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { key: req.key },
      });
      if (!row) throw environmentVariableNotFoundError(req.key);
      return { environmentVariable: environmentVariableToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async createEnvironmentVariable(req, ctx) {
    try {
      const row = await createEnvironmentVariable({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { key: req.key, value: req.value },
      });
      return { environmentVariable: environmentVariableToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async updateEnvironmentVariable(req, ctx) {
    try {
      const row = await updateEnvironmentVariable({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { key: req.key, value: req.value },
      });
      return { environmentVariable: environmentVariableToProto(row) };
    } catch (err) {
      toConnectError(err);
    }
  },

  async deleteEnvironmentVariable(req, ctx) {
    try {
      await deleteEnvironmentVariable({
        ctx: toServiceCtx(getRpcContext(ctx)),
        input: { key: req.key },
      });
      return { success: true };
    } catch (err) {
      toConnectError(err);
    }
  },
};
