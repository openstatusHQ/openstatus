import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { workspace } from "../workspaces/workspace";

export const outboxDeliveryStatus = ["pending", "settled"] as const;

/** How a settled row ended. A row that failed is in `outbox_dead_letter`. */
export const outboxOutcome = ["delivered", "skipped", "canceled"] as const;

/**
 * One delivery per row, for every kind (`monitor.notification`,
 * `page_update.email`, …). Timestamps are unix seconds. Rows are deleted by
 * retention after their counts are rolled into `outbox_summary`.
 */
export const outbox = sqliteTable(
  "outbox",
  {
    // AUTOINCREMENT: an id is never reused after its row is deleted, so a
    // dead letter's `outbox_id` (unique) names one row for good.
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").notNull(),
    dedupKey: text("dedup_key").notNull(),
    /** Rows sharing a key are claimed oldest first; null = no ordering. */
    orderingKey: text("ordering_key"),
    /** What the dashboard reads delivery state by and `cancel` targets. */
    subjectKey: text("subject_key").notNull(),
    workspaceId: integer("workspace_id").references(() => workspace.id),
    payload: text("payload", { mode: "json" }).$type<unknown>().notNull(),
    deliveryStatus: text("delivery_status", { enum: outboxDeliveryStatus })
      .default("pending")
      .notNull(),
    outcome: text("outcome", { enum: outboxOutcome }),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    deadlineAt: integer("deadline_at").notNull(),
    lockedBy: text("locked_by"),
    lockedUntil: integer("locked_until"),
    /** Set for every outcome; retention counts from it. */
    settledAt: integer("settled_at"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("outbox_dedup_key_idx").on(t.dedupKey),
    index("outbox_retention_idx")
      .on(t.kind, t.settledAt)
      .where(sql`${t.deliveryStatus} = 'settled'`),
    index("outbox_claim_idx")
      .on(t.kind, t.nextAttemptAt)
      .where(sql`${t.deliveryStatus} = 'pending'`),
    index("outbox_ordering_idx")
      .on(t.orderingKey)
      .where(sql`${t.deliveryStatus} = 'pending'`),
    index("outbox_subject_idx").on(t.subjectKey),
  ],
);

/**
 * Rows that ran out of attempts or deadline. No foreign keys beyond the
 * workspace: a dead letter outlives the thing it was about.
 */
export const outboxDeadLetter = sqliteTable(
  "outbox_dead_letter",
  {
    // AUTOINCREMENT: retention deletes by this id, so it must not be reused.
    id: integer("id").primaryKey({ autoIncrement: true }),
    outboxId: integer("outbox_id").notNull(),
    kind: text("kind").notNull(),
    dedupKey: text("dedup_key").notNull(),
    orderingKey: text("ordering_key"),
    subjectKey: text("subject_key").notNull(),
    workspaceId: integer("workspace_id").references(() => workspace.id),
    payload: text("payload", { mode: "json" }).$type<unknown>().notNull(),
    attempts: integer("attempts").notNull(),
    finalError: text("final_error"),
    diedAt: integer("died_at").notNull(),
  },
  (t) => [
    // One dead letter per outbox row: a second machine moving the same row
    // inserts nothing. A dedup key can die more than once (enqueued again
    // after its first row died), so it is not unique here.
    uniqueIndex("outbox_dead_letter_outbox_id_idx").on(t.outboxId),
    index("outbox_dead_letter_dedup_key_idx").on(t.dedupKey),
    // Dead-letter retention selects by age across every workspace.
    index("outbox_dead_letter_died_at_idx").on(t.diedAt),
    index("outbox_dead_letter_workspace_id_died_at_idx").on(
      t.workspaceId,
      t.diedAt,
    ),
    index("outbox_dead_letter_subject_idx").on(t.subjectKey),
  ],
);

/**
 * What is left of a subject after retention deleted its rows. Written only by
 * retention; deleted with its subject.
 */
export const outboxSummary = sqliteTable(
  "outbox_summary",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    subjectKey: text("subject_key").notNull(),
    kind: text("kind").notNull(),
    workspaceId: integer("workspace_id").references(() => workspace.id),
    delivered: integer("delivered").default(0).notNull(),
    skipped: integer("skipped").default(0).notNull(),
    canceled: integer("canceled").default(0).notNull(),
    failed: integer("failed").default(0).notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  // The rollups upsert on this pair.
  (t) => [
    uniqueIndex("outbox_summary_subject_kind_idx").on(t.subjectKey, t.kind),
  ],
);
