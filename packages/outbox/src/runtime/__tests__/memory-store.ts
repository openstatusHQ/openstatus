import type { SettleStatement } from "../../db-types";
import type { OutboxRow, Store } from "../../types";

type DeadLetter = { row: OutboxRow; error: string; diedAt: number };

/**
 * An in-memory `Store` with the claim semantics of the SQL one: due, not past
 * the deadline, not leased, and no older pending row on the same ordering key.
 * Time is read from `now()` (milliseconds), so fake timers drive it.
 */
export function createMemoryStore(now: () => number = Date.now) {
  const rows = new Map<number, OutboxRow>();
  const deadLetters: DeadLetter[] = [];
  const settleCalls: { ids: number[]; extra?: SettleStatement[] }[] = [];
  const calls: string[] = [];
  let nextId = 1;

  const seconds = () => Math.floor(now() / 1000);

  function insert(
    overrides: Partial<OutboxRow> & { kind: string; payload: unknown },
  ): OutboxRow {
    const id = overrides.id ?? nextId++;
    nextId = Math.max(nextId, id + 1);
    const t = seconds();
    const row: OutboxRow = {
      id,
      dedupKey: `dedup:${id}`,
      orderingKey: null,
      subjectKey: `subject:${id}`,
      workspaceId: null,
      deliveryStatus: "pending",
      outcome: null,
      attempts: 0,
      nextAttemptAt: t,
      deadlineAt: t + 300,
      lockedBy: null,
      lockedUntil: null,
      settledAt: null,
      lastError: null,
      createdAt: t,
      ...overrides,
    };
    rows.set(id, row);
    return row;
  }

  function isDue(row: OutboxRow, kinds: string[], t: number): boolean {
    return (
      row.deliveryStatus === "pending" &&
      kinds.includes(row.kind) &&
      row.nextAttemptAt <= t &&
      row.deadlineAt > t &&
      (row.lockedUntil === null || row.lockedUntil < t)
    );
  }

  function blockedByOlder(
    row: OutboxRow,
    t: number,
    leaseSeconds: number,
  ): boolean {
    if (row.orderingKey === null) return false;
    for (const other of rows.values()) {
      if (
        other.id < row.id &&
        other.deliveryStatus === "pending" &&
        other.orderingKey === row.orderingKey &&
        other.deadlineAt + leaseSeconds > t
      ) {
        return true;
      }
    }
    return false;
  }

  function unlock(row: OutboxRow): void {
    row.lockedBy = null;
    row.lockedUntil = null;
  }

  const store: Store = {
    async hasDue({ kinds, leaseSeconds }) {
      calls.push("hasDue");
      const t = seconds();
      return [...rows.values()].some(
        (row) => isDue(row, kinds, t) && !blockedByOlder(row, t, leaseSeconds),
      );
    },
    async claim({ workerId, kinds, limit, leaseSeconds }) {
      calls.push("claim");
      const t = seconds();
      const claimed: OutboxRow[] = [];
      for (const row of [...rows.values()].sort((a, b) => a.id - b.id)) {
        if (claimed.length >= limit) break;
        if (!isDue(row, kinds, t) || blockedByOlder(row, t, leaseSeconds)) {
          continue;
        }
        row.lockedBy = workerId;
        row.lockedUntil = Math.min(t + leaseSeconds, row.deadlineAt);
        row.attempts += 1;
        claimed.push({ ...row });
      }
      return claimed;
    },
    async settleDelivered(ids, extra) {
      calls.push("settleDelivered");
      settleCalls.push({ ids, extra });
      for (const id of ids) {
        const row = rows.get(id);
        if (!row) continue;
        if (row.deliveryStatus !== "pending" && row.outcome !== "canceled") {
          continue;
        }
        row.deliveryStatus = "settled";
        row.outcome = "delivered";
        row.settledAt = seconds();
        unlock(row);
      }
    },
    async settleSkipped(entries, workerId) {
      calls.push("settleSkipped");
      for (const { id, reason } of entries) {
        const row = rows.get(id);
        if (!row || row.deliveryStatus !== "pending") continue;
        if (row.lockedBy !== workerId) continue;
        row.deliveryStatus = "settled";
        row.outcome = "skipped";
        row.lastError = reason;
        row.settledAt = seconds();
        unlock(row);
      }
    },
    async reschedule(entries, workerId) {
      calls.push("reschedule");
      for (const { id, error, delaySeconds } of entries) {
        const row = rows.get(id);
        if (!row || row.deliveryStatus !== "pending") continue;
        if (row.lockedBy !== workerId) continue;
        row.lastError = error;
        row.nextAttemptAt = seconds() + delaySeconds;
        unlock(row);
      }
    },
    async release(ids, workerId) {
      calls.push("release");
      for (const id of ids) {
        const row = rows.get(id);
        if (row && row.lockedBy === workerId) unlock(row);
      }
    },
    async releaseWorker({ workerId, exceptIds }) {
      calls.push("releaseWorker");
      for (const row of rows.values()) {
        if (
          row.lockedBy === workerId &&
          row.deliveryStatus === "pending" &&
          !exceptIds.includes(row.id)
        ) {
          unlock(row);
        }
      }
    },
    async deadLetter(entries) {
      calls.push("deadLetter");
      const moved: number[] = [];
      for (const { row, error } of entries) {
        const stored = rows.get(row.id);
        if (!stored || stored.deliveryStatus !== "pending") continue;
        rows.delete(row.id);
        deadLetters.push({ row: stored, error, diedAt: seconds() });
        moved.push(row.id);
      }
      return moved;
    },
    async listExpired({ before, limit }) {
      calls.push("listExpired");
      return [...rows.values()]
        .filter(
          (row) => row.deliveryStatus === "pending" && row.deadlineAt < before,
        )
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    async settledKinds({ exclude }) {
      calls.push("settledKinds");
      const kinds = new Set<string>();
      for (const row of rows.values()) {
        if (row.deliveryStatus === "settled" && !exclude.includes(row.kind)) {
          kinds.add(row.kind);
        }
      }
      return [...kinds];
    },
    async prune({ kind, cutoff, batch }) {
      calls.push("prune");
      const victims = [...rows.values()]
        .filter(
          (row) =>
            row.kind === kind &&
            row.deliveryStatus === "settled" &&
            row.settledAt !== null &&
            row.settledAt < cutoff,
        )
        .slice(0, batch);
      for (const row of victims) rows.delete(row.id);
      return victims.length;
    },
    async pruneDeadLetters({ cutoff, batch }) {
      calls.push("pruneDeadLetters");
      let removed = 0;
      for (let i = deadLetters.length - 1; i >= 0 && removed < batch; i--) {
        const entry = deadLetters[i];
        if (entry && entry.diedAt < cutoff) {
          deadLetters.splice(i, 1);
          removed++;
        }
      }
      return removed;
    },
  };

  return { store, rows, deadLetters, settleCalls, calls, insert };
}
