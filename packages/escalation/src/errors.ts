/**
 * Thrown when an external `ScheduleResolver` port fails during step execution
 * so `@openstatus/outbox` retries the step with backoff.
 */
export class ScheduleResolutionError extends Error {
  override readonly name = "ScheduleResolutionError";

  constructor(
    readonly scheduleId: number,
    override readonly cause: unknown,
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
