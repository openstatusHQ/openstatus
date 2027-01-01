import { draftEntityType, draftStatus } from "@openstatus/db/src/schema";
import { z } from "zod";

const coercedDate = z
  .union([z.string(), z.number(), z.date()])
  .pipe(z.coerce.date());

export const GetDraftInput = z.object({ id: z.number().int() });
export type GetDraftInput = z.infer<typeof GetDraftInput>;

export const ListDraftsInput = z.object({
  /** Defaults to the drafts still waiting; `expired` ones are among them. */
  statuses: z.array(z.enum(draftStatus)).default(["pending"]),
  /** Only drafts that act on this row. */
  subjectType: z.enum(draftEntityType).optional(),
  subjectId: z.number().int().optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
});
export type ListDraftsInput = z.infer<typeof ListDraftsInput>;

/** The `version` of the draft the caller read; a write on another version is refused. */
const readVersion = z.string().max(64).optional();

export const UpdateDraftInput = z
  .object({
    id: z.number().int(),
    /** Replaces the stored input; validated against the verb's schema. */
    input: z.record(z.string(), z.unknown()).optional(),
    /** Set or extend the expiry, up to 30 days after the draft was created. */
    expiresAt: coercedDate.optional(),
    /**
     * The caller was shown that the row the draft acts on changed, and says
     * the draft still fits: the stale check starts over from the row as it is.
     */
    subjectReviewed: z.boolean().optional(),
    version: readVersion,
  })
  .refine(
    (v) =>
      v.input !== undefined ||
      v.expiresAt !== undefined ||
      v.subjectReviewed === true,
    {
      message:
        "At least one of input, expiresAt and subjectReviewed must be provided.",
    },
  );
export type UpdateDraftInput = z.infer<typeof UpdateDraftInput>;

export const DiscardDraftInput = z.object({
  id: z.number().int(),
  version: readVersion,
  /** `abandoned`: a surface discards a draft nobody was shown. Left out, a person or credential chose to. */
  reason: z.enum(["abandoned"]).optional(),
});
export type DiscardDraftInput = z.infer<typeof DiscardDraftInput>;

export const PublishDraftInput = z.object({
  id: z.number().int(),
  /**
   * The publisher's notify choice for this draft. Left out, the drafter's
   * suggestion in the stored input stands.
   */
  notify: z.boolean().optional(),
  /**
   * The `version` of the draft the publisher was shown. Publishing is refused
   * when the draft was edited since, so nobody publishes what they did not see.
   */
  version: readVersion,
});
export type PublishDraftInput = z.infer<typeof PublishDraftInput>;
