import { draft } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { holdsScope, requireGroupScope, requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { NotFoundError } from "../errors";
import { emitEvent } from "../webhook/emit";
import type { Draftable } from "./define";
import {
  type DraftView,
  assertExpiresAt,
  defaultExpiresAt,
  draftedByOf,
  getRegistration,
  loadSubjectFingerprint,
  parseInput,
  toDraftView,
  toStoredInput,
} from "./internal";

/** What a caller may say about the draft it asks for. */
export type DraftOptions = {
  /** Until when it may be published; the verb's default otherwise. */
  expiresAt?: Date;
};

/**
 * What a draftable verb returns: the verb ran and its result is public, or
 * the call was stored and nothing is public yet.
 */
export type Drafted<O> =
  | { state: "published"; result: O }
  | { state: "draft"; draft: DraftView };

export type DraftableVerb<I, O> = (args: {
  ctx: ServiceContext;
  input: I;
  /** `true` or options: store the call as a draft whatever the caller may do. */
  draft?: boolean | DraftOptions;
}) => Promise<Drafted<O>>;

/** Why a call is stored and not run, or `null` when it runs. See docs/DRAFTS.md. */
// oxlint-disable-next-line openstatus/services-verbs-require-scope -- decides and does nothing: the verb it gates, or saveDraft, checks the scope
export function draftReason(
  ctx: ServiceContext,
  registration: Pick<Draftable, "group">,
  requested: boolean,
): "requested" | "agent" | "scope" | null {
  if (requested) return "requested";
  if (ctx.via === "agent") return "agent";
  if (!holdsScope(ctx, `${registration.group}:write`)) return "scope";
  return null;
}

/**
 * Wraps a registered verb: runs it, or stores the call as a draft. The only
 * export of the verb an adapter may import (`services-draftable-through-wrapper`).
 */
export function draftable<I, O>(
  registration: Draftable<I, O>,
): DraftableVerb<I, O> {
  return async ({ ctx, input, draft: requested }) => {
    const options = typeof requested === "object" ? requested : {};
    const reason = draftReason(ctx, registration, Boolean(requested));
    if (reason === null) {
      return {
        state: "published",
        result: await registration.run({ ctx, input }),
      };
    }
    const saved = await saveDraft({
      ctx,
      verb: registration.verb,
      input,
      options,
    });
    return { state: "draft", draft: saved };
  };
}

/**
 * Store a call to a registered verb. Nothing is written to the entity tables.
 * Not exported from the package: a draft is created by calling the verb.
 */
export async function saveDraft(args: {
  ctx: ServiceContext;
  verb: string;
  input: unknown;
  options?: DraftOptions;
}): Promise<DraftView> {
  const { ctx } = args;
  requireScope(ctx, "any");
  const options = args.options ?? {};
  const registration = getRegistration(args.verb);
  requireGroupScope(ctx, registration.group, "draft");

  const { subject } = registration;
  const stored = toStoredInput(args.input);
  const parsed = parseInput<Record<string, unknown>>(registration, stored);
  const actorUserId = tryGetActorUserId(ctx.actor);
  const now = new Date();
  if (options.expiresAt) assertExpiresAt(options.expiresAt, now, now);

  return withTransaction(ctx, async (tx) => {
    let subjectId: number | null = null;
    let subjectFingerprint: string | null = null;

    // The row a draft acts on exists: before that, the draft that creates it is edited.
    if (subject !== null) {
      subjectId = Number(parsed[subject.field]);
      subjectFingerprint = await loadSubjectFingerprint(
        tx,
        ctx.workspace.id,
        subject.type,
        subjectId,
      );
      if (subjectFingerprint === null) {
        throw new NotFoundError(subject.type, subjectId);
      }
    }

    const row = await tx
      .insert(draft)
      .values({
        workspaceId: ctx.workspace.id,
        verb: registration.verb,
        group: registration.group,
        input: stored,
        subjectType: subject?.type ?? null,
        subjectId,
        subjectFingerprint,
        draftedBy: draftedByOf(ctx),
        createdBy: actorUserId,
        updatedBy: actorUserId,
        expiresAt:
          options.expiresAt ?? defaultExpiresAt(registration, parsed, now),
      })
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "draft.create",
      entityType: "draft",
      entityId: row.id,
      after: row,
      metadata: { verb: row.verb },
    });
    await emitEvent(tx, ctx, {
      type: "draft.created",
      data: { draft: String(row.id) },
    });

    return toDraftView(row, now);
  });
}
