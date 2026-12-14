import type { KindDefinition } from "./types";

function fail(definition: { kind?: unknown }, reason: string): never {
  throw new Error(
    `defineKind(${JSON.stringify(definition.kind ?? null)}): ${reason}`,
  );
}

const isPositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

const isPositiveInteger = (value: unknown): value is number =>
  isPositive(value) && Number.isInteger(value);

/**
 * Declares a kind: its name, lane, payload schema, deadline, retention and
 * optional backoff. Validates the definition and returns it frozen. Import
 * nothing heavy next to a definition: it runs on both the enqueue side (Edge)
 * and the delivery side.
 */
export function defineKind<TPayload>(
  definition: KindDefinition<TPayload>,
): KindDefinition<TPayload> {
  if (typeof definition.kind !== "string" || definition.kind.trim() === "") {
    fail(definition, "`kind` must be a non-empty string");
  }
  if (typeof definition.lane !== "string" || definition.lane.trim() === "") {
    fail(definition, "`lane` must be a non-empty string");
  }
  if (
    typeof definition.payload?.parse !== "function" ||
    typeof definition.payload?.safeParse !== "function"
  ) {
    fail(definition, "`payload` must be a zod schema");
  }
  if (!isPositiveInteger(definition.deadlineSeconds)) {
    fail(definition, "`deadlineSeconds` must be a positive integer");
  }
  if (!isPositive(definition.retentionDays)) {
    fail(definition, "`retentionDays` must be a positive number");
  }
  const backoff = definition.backoff;
  if (
    backoff != null &&
    (!isPositiveInteger(backoff.baseSeconds) ||
      !isPositiveInteger(backoff.capSeconds) ||
      backoff.capSeconds < backoff.baseSeconds)
  ) {
    fail(
      definition,
      "`backoff` must have a positive integer `baseSeconds` and a `capSeconds` no lower",
    );
  }
  return Object.freeze({
    kind: definition.kind,
    lane: definition.lane,
    payload: definition.payload,
    deadlineSeconds: definition.deadlineSeconds,
    retentionDays: definition.retentionDays,
    ...(backoff != null && {
      backoff: Object.freeze({
        baseSeconds: backoff.baseSeconds,
        capSeconds: backoff.capSeconds,
      }),
    }),
  });
}
