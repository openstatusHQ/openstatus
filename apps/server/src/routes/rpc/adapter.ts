import { Code, ConnectError } from "@connectrpc/connect";
import type { ScopeGroup } from "@openstatus/db/src/schema";
import {
  ConcurrentUpdateError,
  LimitExceededError,
  type LimitKey,
  type ServiceContext,
  ServiceError,
} from "@openstatus/services";
import { holdsScope } from "@openstatus/services/auth";
import { ZodError } from "zod";

import { tb } from "@/libs/clients";

import type { RpcContext } from "./interceptors";

/**
 * Translate Connect RPC auth context into a `ServiceContext`. The
 * `apiKeyId` is the real key identifier captured by the auth
 * interceptor — audit rows can attribute mutations to the specific key.
 */
export function toServiceCtx(rpcCtx: RpcContext): ServiceContext {
  return {
    workspace: rpcCtx.workspace,
    actor: {
      type: "apiKey",
      keyId: rpcCtx.apiKey.id,
      userId: rpcCtx.apiKey.createdById,
      scopes: rpcCtx.apiKey.scopes,
    },
    requestId: rpcCtx.requestId,
    tb,
  };
}

/**
 * The page a `List*` request asks for. Every list handler reads `limit` and
 * `offset` through this, so one default and one meaning of "absent" hold
 * across the API. Nothing is clamped here: `check:rpc` holds each request to
 * `limit` 1-100 and `offset` >= 0, and the validation interceptor rejects a
 * request outside them before the handler runs.
 */
export function pageOf(
  req: { limit?: number; offset?: number },
  defaultLimit = 50,
): { limit: number; offset: number } {
  return { limit: req.limit ?? defaultLimit, offset: req.offset ?? 0 };
}

/**
 * Map any error thrown by a service call to a `ConnectError`. Preserves the
 * existing Connect error surface — granular reasons carried by the caller's
 * per-handler error helpers (in `errors.ts`) still bypass this mapper since
 * they throw `ConnectError` directly. Errors it can't classify propagate
 * untouched to `errorInterceptor`, which logs and redacts them.
 */
export function toConnectError(err: unknown): never {
  if (err instanceof ConnectError) throw err;
  if (err instanceof ZodError) {
    throw new ConnectError(
      `Invalid request: ${err.message}`,
      Code.InvalidArgument,
    );
  }
  // A lost race is retryable; other conflicts need the caller to change state.
  if (err instanceof ConcurrentUpdateError) {
    throw new ConnectError(err.message, Code.Aborted);
  }
  if (err instanceof ServiceError) {
    switch (err.code) {
      case "NOT_FOUND":
        throw new ConnectError(err.message, Code.NotFound);
      case "FORBIDDEN":
        throw new ConnectError(err.message, Code.PermissionDenied);
      case "UNAUTHORIZED":
        throw new ConnectError(err.message, Code.Unauthenticated);
      case "CONFLICT":
        throw new ConnectError(err.message, Code.FailedPrecondition);
      case "VALIDATION":
        throw new ConnectError(err.message, Code.InvalidArgument);
      case "LIMIT_EXCEEDED":
        throw new ConnectError(err.message, Code.ResourceExhausted);
      case "PRECONDITION_FAILED":
        throw new ConnectError(err.message, Code.FailedPrecondition);
      case "INTERNAL":
        throw new ConnectError(err.message, Code.Internal);
    }
  }
  // Unclassified: rethrow raw so `errorInterceptor` handles it. Only the
  // interceptor holds the `RpcContext`, so it's the only layer that can put
  // the request id in both the log line and the client's message.
  throw err;
}

/**
 * The public API reports a reached plan cap as PermissionDenied ("upgrade"),
 * not the ResourceExhausted that `toConnectError` gives `LIMIT_EXCEEDED`.
 */
export function rethrowPlanLimit(
  err: unknown,
  limit: LimitKey,
  message: string,
): never {
  if (err instanceof LimitExceededError && err.limit === limit) {
    throw new ConnectError(message, Code.PermissionDenied);
  }
  toConnectError(err);
}

/**
 * The `draft` flag of a draftable RPC. A credential that may draft but not
 * publish must send `draft: true`: a typed client (Terraform, the CLI) that
 * expects the resource back would otherwise get a draft and read nothing.
 */
export function draftFlag(
  rpcCtx: RpcContext,
  group: ScopeGroup,
  requested: boolean | undefined,
): boolean {
  if (requested === true) return true;
  if (!holdsScope(toServiceCtx(rpcCtx), `${group}:write`)) {
    throw new ConnectError(
      `This credential holds ${group}:draft, not ${group}:write: it can save this change as a draft but not publish it. Send \`draft: true\`.`,
      Code.PermissionDenied,
    );
  }
  return false;
}
