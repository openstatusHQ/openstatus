import type {
  McpServer,
  RegisteredTool,
  ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequiredScope, Scope } from "@openstatus/db/src/schema";
import { isReadScope } from "@openstatus/db/src/schema/api-keys/constants";
import type { ServiceContext } from "@openstatus/services";
import { matchesScope } from "@openstatus/services/auth";
import type { ZodRawShape } from "zod";

/**
 * Annotation hints carried through to the SDK. These are first-class
 * MCP-spec metadata that clients use for UX decisions (caching,
 * confirmation prompts, rendering). We mirror the standard fields.
 *
 * `readOnlyHint` is allowed alongside `scope` — they convey related
 * but distinct information (server-side access control vs.
 * client-facing hint), and external MCP clients (Claude Desktop,
 * Cursor) read the annotation, not our scope. The wrapper validates
 * that the two don't disagree (a write tool with `readOnlyHint: true`
 * would lie to clients).
 */
type ToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  title?: string;
};

/**
 * Tool config layered on top of the MCP SDK's `registerTool` shape.
 * `scope` is what the credential must satisfy: a group scope, or `any`
 * for tools every authenticated key may see.
 */
type ScopedToolDefinition<
  InputArgs extends ZodRawShape | undefined,
  OutputArgs extends ZodRawShape | undefined,
> = {
  scope: RequiredScope;
  description: string;
  /** Human-readable name for display; derived from `name` when omitted. */
  title?: string;
  annotations?: ToolAnnotations;
  inputSchema?: InputArgs;
  outputSchema?: OutputArgs;
  // Passed to clients verbatim in `tools/list`; extensions such as MCP Apps read it.
  _meta?: Record<string, unknown>;
};

/**
 * Turn a snake_case tool name into a display title (`add_incident_note` →
 * `Add incident note`). The Claude Connectors Directory requires every
 * tool to carry a `title`; deriving it here guarantees new tools have one.
 */
function defaultToolTitle(name: string): string {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Read the actor's scopes for tool gating. Per the plan, non-key
 * actors (today: nothing else hits MCP, but defense-in-depth) get
 * full access — they're already past their own auth boundary.
 */
function actorScopes(ctx: ServiceContext): Scope[] {
  if (ctx.actor.type === "apiKey" || ctx.actor.type === "mcp") {
    return ctx.actor.scopes;
  }
  return ["*"];
}

/**
 * Register an MCP tool only when the calling actor's scopes satisfy
 * `def.scope`. Read-only keys never see write tools in `tools/list`,
 * because skipped tools aren't registered with the server at all.
 *
 * Defense in depth: even if the filter has a bug, the underlying
 * service verb still calls `requireScope(ctx, '<group>:write')` and
 * throws `ForbiddenError`. The filter is UX; the service check is
 * correctness.
 *
 * Returns the `RegisteredTool` when registered, `undefined` when
 * filtered out (so callers can still maintain a `Map<name,
 * RegisteredTool>` for tests / debugging).
 */
export function registerScopedTool<
  // oxlint-disable-next-line typescript/no-explicit-any -- SDK uses `any` here too
  InputArgs extends ZodRawShape | undefined = any,
  // oxlint-disable-next-line typescript/no-explicit-any -- SDK uses `any` here too
  OutputArgs extends ZodRawShape | undefined = any,
>(
  server: McpServer,
  ctx: ServiceContext,
  name: string,
  def: ScopedToolDefinition<InputArgs, OutputArgs>,
  handler: ToolCallback<InputArgs extends ZodRawShape ? InputArgs : undefined>,
): RegisteredTool | undefined {
  if (!matchesScope(actorScopes(ctx), def.scope)) {
    return undefined;
  }

  const { scope, title, annotations, ...rest } = def;

  // Defense: a write tool with `readOnlyHint: true` would lie to MCP
  // clients (Claude Desktop, Cursor) about safe-to-call status. Catch
  // disagreement at registration so it can never ship.
  if (
    annotations?.readOnlyHint !== undefined &&
    annotations.readOnlyHint !== isReadScope(scope)
  ) {
    throw new Error(
      `MCP tool "${name}": scope="${scope}" disagrees with annotations.readOnlyHint=${annotations.readOnlyHint}`,
    );
  }

  // Top-level `title` is the MCP spec's display name; mirror it into
  // `annotations.title` for clients and directories that still read the
  // legacy field.
  const resolvedTitle = title ?? annotations?.title ?? defaultToolTitle(name);
  const merged = {
    ...rest,
    title: resolvedTitle,
    annotations: { ...annotations, title: resolvedTitle },
  };
  // TODO(mcp-sdk): drop these casts when @modelcontextprotocol/sdk
  // exports the canonical config + handler types. The generic plumbing
  // around `registerTool` doesn't currently let us thread our narrowed
  // `ScopedToolDefinition` through without a cast at the boundary.
  // oxlint-disable-next-line typescript/no-explicit-any -- pass-through to SDK
  return server.registerTool(name, merged as any, handler as any);
}
