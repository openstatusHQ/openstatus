import { db, eq, like } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  outboxSummary,
} from "@openstatus/db/src/schema";

// Committed rows: the store writes with db.batch, which a test transaction
// cannot run. Every kind a suite uses starts with its own run id, so claims
// and cleanup never reach another suite's rows.

export const now = () => Math.floor(Date.now() / 1000);

export function testRun(name: string) {
  const prefix = `test:${name}:${crypto.randomUUID()}`;
  return {
    kind: (suffix = "a") => `${prefix}:${suffix}`,
    subject: (suffix = "s") => `${prefix}:subject:${suffix}`,
    /** Ordering keys are global; one per run keeps suites apart. */
    key: (suffix = "k") => `${prefix}:key:${suffix}`,
    async cleanup() {
      await db.delete(outbox).where(like(outbox.kind, `${prefix}%`));
      await db
        .delete(outboxDeadLetter)
        .where(like(outboxDeadLetter.kind, `${prefix}%`));
      await db
        .delete(outboxSummary)
        .where(like(outboxSummary.kind, `${prefix}%`));
    },
  };
}

export async function insertRow(args: {
  kind: string;
  subjectKey: string;
  orderingKey?: string | null;
  workspaceId?: number | null;
  deliveryStatus?: "pending" | "settled";
  outcome?: "delivered" | "skipped" | "canceled" | null;
  nextAttemptAt?: number;
  deadlineAt?: number;
  settledAt?: number | null;
  createdAt?: number;
}) {
  const t = now();
  const [row] = await db
    .insert(outbox)
    .values({
      kind: args.kind,
      dedupKey: crypto.randomUUID(),
      orderingKey: args.orderingKey ?? null,
      subjectKey: args.subjectKey,
      workspaceId: args.workspaceId ?? null,
      payload: { n: 1 },
      deliveryStatus: args.deliveryStatus ?? "pending",
      outcome: args.outcome ?? null,
      nextAttemptAt: args.nextAttemptAt ?? t,
      deadlineAt: args.deadlineAt ?? t + 300,
      settledAt: args.settledAt ?? null,
      createdAt: args.createdAt ?? t,
    })
    .returning();
  if (!row) throw new Error("outbox insert returned no row");
  return row;
}

export const getRow = (id: number) =>
  db.select().from(outbox).where(eq(outbox.id, id)).get();
