import type { db } from "@openstatus/db";

/**
 * The package never opens a connection. Every function is handed the handle it
 * runs on, so these are type-only views of the client the host passes in.
 */
export type OutboxDb = typeof db;

export type OutboxTx = Parameters<Parameters<OutboxDb["transaction"]>[0]>[0];

/** A statement that can ride in the same batch as a settle. */
export type SettleStatement = Parameters<OutboxDb["batch"]>[0][number];
