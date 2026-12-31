import { z } from "zod";

import type { DraftView } from "../draft";
import { draftVersionOf } from "../draft/internal";
import { dashboardUrl } from "./urls";

/** Where a person reviews, edits and publishes a draft. */
export function draftUrl(id: number): string {
  return dashboardUrl(`/drafts/${id}`);
}

export const DRAFT_NOTE =
  "Saved as a draft. Nothing is public yet and no subscriber was notified. A person with write access reviews and publishes it at `url`; tell the user where to find it.";

/** A draft as a tool result shows it: enough to name it and to point at it. */
export const draftToolOutput = z.object({
  id: z.number().int(),
  verb: z.string(),
  status: z.enum(["pending", "published", "discarded"]),
  expired: z.boolean(),
  title: z.string(),
  text: z.string(),
  expiresAt: z.string(),
  /** Names this version of the draft's content: it changes with every edit. */
  version: z.string(),
  url: z.string(),
  note: z.string(),
});
export type DraftToolOutput = z.infer<typeof draftToolOutput>;

export function toDraftToolOutput(draft: DraftView): DraftToolOutput {
  return {
    id: draft.id,
    verb: draft.verb,
    status: draft.status,
    expired: draft.expired,
    title: draft.summary?.title ?? draft.verb,
    text: draft.summary?.text ?? "",
    expiresAt: draft.expiresAt.toISOString(),
    version: draftVersionOf(draft),
    url: draftUrl(draft.id),
    note:
      draft.status === "pending"
        ? DRAFT_NOTE
        : `This draft is ${draft.status}.`,
  };
}

/**
 * The output of a tool over a draftable verb: `state: "published"` with the
 * verb's fields, or `state: "draft"` with `draft` and none of them. A flat
 * object, as the MCP adapter needs, so the published fields are optional.
 */
export function draftableOutput<Shape extends z.ZodRawShape>(
  published: z.ZodObject<Shape>,
) {
  return published.partial().extend({
    state: z
      .enum(["published", "draft"])
      .describe(
        "published = the change is live. draft = it was stored for review; nothing is public and only `draft` is set.",
      ),
    draft: draftToolOutput.optional(),
  });
}

export function draftResult(draft: DraftView) {
  return { state: "draft" as const, draft: toDraftToolOutput(draft) };
}

/** Input fields every tool over a draftable verb takes. */
export const draftFlagShape = {
  draft: z
    .boolean()
    .optional()
    .describe(
      "true = save as a draft for a person to review and publish, instead of publishing now. A credential without write access always saves a draft.",
    ),
};
