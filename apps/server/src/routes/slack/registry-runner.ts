import type { ServiceContext } from "@openstatus/services";
import {
  type AgentToolName,
  type AnyAgentTool,
  type SummaryLine,
  agentTools,
  isAgentToolAvailable,
} from "@openstatus/services/agent-tools";
import { type Tool, tool } from "ai";
import { ZodObject, type ZodType, type z } from "zod";

/**
 * Marker shape returned by destructive tool wrappers. The agent handler
 * detects it and posts a Block Kit confirmation card; the user's button
 * click then drives `executeRegistryAction` (see interactions.ts).
 *
 * `input` is the raw model input — it is persisted and re-runs through the
 * tool at approval time, so carry-forward enrichment recomputes from fresh
 * state then. `displayInput` is an enriched snapshot used only to render the
 * confirmation card; freezing it into `input` would publish stale impacts if
 * state changed between draft and approval.
 */
export type SlackToolDraft = {
  needsConfirmation: true;
  toolName: string;
  input: unknown;
  displayInput: unknown;
  /** Card lines for a tool that summarizes its change against the stored entity. */
  changeLines?: SummaryLine[];
  /**
   * Set by a tool over a draftable verb: the call was stored as this draft
   * row, and the card publishes that row instead of re-running the tool.
   */
  draftId?: number;
  /** Until when the draft may be published, ISO 8601. */
  draftExpiresAt?: string;
  /** The version of the draft the card shows. */
  draftVersion?: string;
};

/** Undefined when the tool has no change summary or the entity cannot be read; the card then shows the proposed values. */
export async function loadChangeLines(
  t: AnyAgentTool,
  ctx: ServiceContext,
  input: unknown,
): Promise<SummaryLine[] | undefined> {
  const { loadBefore, summarizeChange } = t.approval ?? {};
  if (!loadBefore || !summarizeChange) return undefined;
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const id = (input as Record<string, unknown>)[loadBefore.idField];
    return summarizeChange(input, await loadBefore.load({ ctx, id }));
  } catch {
    return undefined;
  }
}

export function isSlackToolDraft(value: unknown): value is SlackToolDraft {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.needsConfirmation === true && typeof v.toolName === "string";
}

/**
 * Build the AI SDK tools dictionary backed by the registry. Read tools
 * execute server-side immediately; destructive tools return a draft for
 * the user to approve. The LLM-facing schema for HITL tools omits the
 * extraFlag fields (e.g. `notify`) so the model can't be expected to
 * answer them — the user supplies them via the Block Kit buttons.
 */
export function buildSlackTools(
  ctx: ServiceContext,
  /** Surface-only tools (e.g. reading the channel the user is viewing). */
  extras?: Record<string, Tool>,
  /** Told of every draft row a tool call saves, so none is left without a card. */
  onDraftSaved?: (draftId: number) => void,
): Record<string, Tool> {
  const out: Record<string, Tool> = {};
  for (const name of Object.keys(agentTools) as AgentToolName[]) {
    const t: AnyAgentTool = agentTools[name];
    if (!isAgentToolAvailable(t, ctx.workspace)) continue;
    // A turn runs the model under a person's identity and can never publish.
    if (t.agentTurn === false) continue;
    out[name] = buildTool(t, ctx, onDraftSaved);
  }
  return { ...out, ...extras };
}

export function buildTool(
  t: AnyAgentTool,
  ctx: ServiceContext,
  onDraftSaved?: (draftId: number) => void,
): Tool {
  // HITL is gated on `destructive`, not on scope: a non-destructive
  // write (none today, but conceivable — e.g. an idempotent reconcile)
  // should run inline like reads do.
  if (!t.destructive) {
    return tool({
      description: t.description,
      inputSchema: t.inputSchema,
      execute: async (input: unknown) => {
        const parsed = t.inputSchema.parse(input);
        return t.run({ ctx, input: parsed });
      },
    });
  }

  // Destructive: hide extraFlag fields from the LLM so it can't omit them
  // and so it can't pre-decide a value the user owns. The full schema
  // re-validates after applyFlags on button click.
  const draftSchema = deriveDraftSchema(t);
  if (t.draft) {
    return tool({
      description: draftToolDescription(t),
      inputSchema: draftSchema,
      execute: async (input: unknown) => {
        const parsed = draftSchema.parse(input);
        // The flags the model does not see are off in the stored draft: they
        // are the publisher's choice, made on the card.
        const full = t.inputSchema.parse(
          t.approval?.applyFlags ? t.approval.applyFlags(parsed, {}) : parsed,
        );
        const output = await t.run({ ctx, input: full });
        const saved = draftOf(output);
        // Only an agent turn reaches this, and an agent turn always drafts.
        if (!saved) return output;
        onDraftSaved?.(saved.id);
        const displayInput = t.approval?.prepareDraftInput
          ? await t.approval.prepareDraftInput({ ctx, input: parsed })
          : parsed;
        const draft: SlackToolDraft = {
          needsConfirmation: true,
          toolName: t.name,
          input: parsed,
          displayInput,
          changeLines: await loadChangeLines(t, ctx, parsed),
          draftId: saved.id,
          draftExpiresAt: saved.expiresAt,
          draftVersion: saved.version,
        };
        return draft;
      },
    });
  }
  return tool({
    description: draftToolDescription(t),
    inputSchema: draftSchema,
    execute: async (input: unknown) => {
      const parsed = draftSchema.parse(input);
      const displayInput = t.approval?.prepareDraftInput
        ? await t.approval.prepareDraftInput({ ctx, input: parsed })
        : parsed;
      const draft: SlackToolDraft = {
        needsConfirmation: true,
        toolName: t.name,
        input: parsed,
        displayInput,
        changeLines: await loadChangeLines(t, ctx, parsed),
      };
      return draft;
    },
  });
}

/** The draft in a tool output with `state: "draft"`, as `draftableOutput` shapes it. */
function draftOf(
  output: unknown,
): { id: number; expiresAt: string; version?: string } | null {
  if (typeof output !== "object" || output === null) return null;
  const { state, draft } = output as { state?: unknown; draft?: unknown };
  if (state !== "draft" || typeof draft !== "object" || draft === null) {
    return null;
  }
  const { id, expiresAt, version } = draft as {
    id?: unknown;
    expiresAt?: unknown;
    version?: unknown;
  };
  if (typeof id !== "number" || typeof expiresAt !== "string") return null;
  return {
    id,
    expiresAt,
    version: typeof version === "string" ? version : undefined,
  };
}

/**
 * Registry descriptions document execute-time semantics ("PUBLIC … irreversible
 * side effects"), which don't hold here — destructive calls only produce a draft
 * for the Block Kit card. Left unqualified, the model reads the warning and asks
 * for permission in prose instead of calling, and the user never gets a card.
 */
export function draftToolDescription(t: AnyAgentTool): string {
  const flags = t.approval?.extraFlags ?? [];
  const flagNote = flags.length
    ? ` The card also carries the user's ${flags.map((f) => `\`${f.id}\``).join(", ")} choice as a button, so never ask about it.`
    : "";
  if (t.draft) {
    return `${t.description}

IN SLACK THIS CALL SAVES A DRAFT AND PUBLISHES NOTHING. It renders a card with Publish/Discard buttons; nothing is public or notified until a person clicks Publish.${flagNote} Call this tool as soon as you have the required ids — do NOT describe the draft in a message and ask for permission first, because that leaves the user with no card to click. A report or maintenance whose card is still a draft has no row yet: to change it, call update_draft on that draft.`;
  }
  return `${t.description}

IN SLACK THIS CALL DOES NOT EXECUTE. It renders an approval card with Approve/Cancel buttons; nothing is created, published, or notified until the user clicks Approve.${flagNote} Call this tool as soon as you have the required ids — do NOT describe the draft in a message and ask for permission first, because that leaves the user with no card to click.`;
}

/**
 * Return a schema that omits every extraFlag field declared on the tool's
 * approval metadata. Used only for the Slack LLM-facing schema; the
 * registry's strict schema is the source of truth at execute time.
 *
 * Throws if `inputSchema` isn't a ZodObject — `.omit` only exists there,
 * and a union/intersection at the root would otherwise produce a
 * confusing runtime error several frames deep.
 */
export function deriveDraftSchema(t: AnyAgentTool): ZodType {
  const flagIds = t.approval?.extraFlags?.map((f) => f.id) ?? [];
  // An agent turn always drafts, so the `draft` flag is not the model's to set.
  if (t.draft) flagIds.push("draft");
  if (flagIds.length === 0) return t.inputSchema;
  if (!(t.inputSchema instanceof ZodObject)) {
    throw new Error(
      `slack registry: tool "${t.name}" declares extraFlags but inputSchema is not a ZodObject; .omit() is unavailable.`,
    );
  }
  const obj = t.inputSchema as unknown as ZodObject<z.ZodRawShape>;
  const mask: Record<string, true> = {};
  for (const id of flagIds) mask[id] = true;
  try {
    return obj.omit(mask) as unknown as ZodType;
  } catch (error) {
    // zod refuses `.omit` on an object with refinements. Without extraFlags
    // the only field to hide is `draft`, which changes nothing in a turn that
    // always drafts, so the full schema is safe to show.
    if (t.approval?.extraFlags?.length) throw error;
    return t.inputSchema;
  }
}

/**
 * Look up a registry tool by name. Used by the Slack interaction handler
 * when resuming a pending action from the carrier.
 */
export function getRegistryTool(name: string): AnyAgentTool | undefined {
  return (agentTools as Record<string, AnyAgentTool>)[name];
}

/**
 * Drive a pending action through the registry: apply user-supplied flags,
 * parse against the strict registry schema, execute. Returns the parsed
 * input + raw output so the presenter can render. Throws whatever
 * `tool.run` throws — the caller maps it.
 */
export async function executeRegistryAction(args: {
  tool: AnyAgentTool;
  ctx: ServiceContext;
  draftInput: unknown;
  flags: Record<string, boolean>;
}): Promise<{ input: unknown; output: unknown }> {
  const { tool: t, ctx, draftInput, flags } = args;
  const finalInput = t.approval?.applyFlags
    ? t.approval.applyFlags(draftInput, flags)
    : draftInput;
  // Parse against the strict registry schema — this is the boundary
  // that gates `notify` (and any other extraFlag-injected fields).
  const parsed = t.inputSchema.parse(finalInput);
  const output = await t.run({ ctx, input: parsed });
  return { input: parsed, output };
}
