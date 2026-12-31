import type { DraftEntityType, ScopeGroup } from "@openstatus/db/src/schema";

import type { ServiceContext } from "../context";

/** What a card, a list row or a tool result shows of a draft. */
export type DraftSummary = { title: string; text: string };

type InputSchema<I> = {
  safeParse(
    value: unknown,
  ): { success: true; data: I } | { success: false; error: Error };
};

/**
 * One draftable verb. `I` is the verb's input as its callers send it, `O`
 * what the verb returns.
 */
export type Draftable<I = unknown, O = unknown> = {
  /** The name stored on the draft row, e.g. `statusReport.create`. Never rename one. */
  verb: string;
  /** The scope group: `<group>:draft` saves a draft, `<group>:write` publishes it. */
  group: ScopeGroup;
  /** Validates the input when the draft is saved, and again when it is published. */
  schema: InputSchema<I>;
  /** The service verb itself, unchanged. It runs when the draft is published. */
  run: (args: { ctx: ServiceContext; input: I }) => Promise<O>;
  /**
   * The existing row the verb acts on, as the input field that holds its id,
   * or `null` for a verb that creates. The stale check and the drafts listed
   * on that row's page use it.
   */
  subject: { type: DraftEntityType; field: keyof I & string } | null;
  /** The row a creating verb returns, recorded on the published draft. */
  result?: { type: DraftEntityType; id: (output: O) => number };
  /**
   * For a verb that takes `notify`: queues the fan-out if the verb did not,
   * and reports whether subscribers were notified, as adapters do on a direct call.
   */
  notify?: (args: { ctx: ServiceContext; output: O }) => Promise<boolean>;
  /** A title and text for cards in Slack, MCP results and the drafts list. */
  summarize: (input: I) => DraftSummary;
  /**
   * Until when a draft of this verb may be published, by default: hours from
   * now, or a moment read from the input. A moment already past falls back to
   * 24 hours, and every expiry is capped at 30 days after the draft was created.
   */
  ttl: { hours: number } | ((input: I) => Date);
};

// Erased for the map: a registration is looked up by the name on a row.
// oxlint-disable-next-line typescript/no-explicit-any -- I and O differ per verb
export type AnyDraftable = Draftable<any, any>;

const registry = new Map<string, AnyDraftable>();

/**
 * Register a verb as draftable. `packages/services/src/draft/registry.ts`
 * holds every call; `docs/DRAFTS.md` lists them and `pnpm check:drafts`
 * holds that list to the code.
 */
export function defineDraftable<I, O>(
  registration: Draftable<I, O>,
): Draftable<I, O> {
  if (registry.has(registration.verb)) {
    throw new Error(`draftable verb ${registration.verb} is registered twice`);
  }
  registry.set(registration.verb, registration);
  return registration;
}

export function findDraftable(verb: string): AnyDraftable | undefined {
  return registry.get(verb);
}

export function listDraftables(): AnyDraftable[] {
  return [...registry.values()];
}
