/** Thrown when a ScheduleResolver port fails so callers can retry the step. */
export class ScheduleResolutionError extends Error {
  override readonly name = "ScheduleResolutionError";

  constructor(
    readonly scheduleId: number,
    readonly cause: unknown,
  ) {
    super(`Failed to resolve schedule #${scheduleId}`);
  }
}

export function assertNever(
  value: never,
  context = "Unhandled variant",
): never {
  throw new Error(`${context}: ${JSON.stringify(value)}`);
}
