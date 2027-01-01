export const draftStatus = ["pending", "published", "discarded"] as const;
export type DraftStatus = (typeof draftStatus)[number];

// How the draft came to be: an agent turn or a credential, or a person.
export const draftAuthor = ["agent", "user"] as const;
export type DraftAuthor = (typeof draftAuthor)[number];

// Rows a draft can act on, or create when it is published.
export const draftEntityType = ["status_report", "maintenance"] as const;
export type DraftEntityType = (typeof draftEntityType)[number];

/** A draft can be kept publishable for this long after it was created. */
export const DRAFT_MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Published and discarded rows are deleted this long after their last change. */
export const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
