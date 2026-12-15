import { Cron, Effect, Fiber, Result, Schedule } from "effect";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { captureExceptionMock } = vi.hoisted(() => ({
  captureExceptionMock: vi.fn(),
}));

vi.mock("@sentry/node", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sentry/node")>();
  return {
    ...actual,
    captureException: captureExceptionMock,
  };
});

import { SCHEDULED_TASKS, scheduleTask } from "./scheduler";

describe("SCHEDULED_TASKS", () => {
  test("every expression parses", () => {
    for (const task of SCHEDULED_TASKS) {
      const parsed = Cron.parse(task.expression);
      expect(Result.isSuccess(parsed)).toBe(true);
    }
  });

  test("task names are unique", () => {
    const names = SCHEDULED_TASKS.map((task) => task.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("scheduleTask", () => {
  beforeEach(() => {
    captureExceptionMock.mockClear();
  });

  test("waits for the schedule instead of running immediately on start and interrupts cleanly", async () => {
    const run = vi.fn().mockResolvedValue({ ok: true });

    const fiber = scheduleTask(
      {
        name: "future-task",
        expression: "0 0 1 1 *",
        run,
      },
      { schedule: Schedule.spaced("1 hour") },
    );

    await new Promise((r) => setTimeout(r, 30));
    expect(run).not.toHaveBeenCalled();

    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  test("keeps running when cronCompleted throws instead of killing the fiber", async () => {
    let runs = 0;
    const cronCompleted = vi
      .fn()
      .mockRejectedValueOnce(new Error("check-in failed"))
      .mockResolvedValue(undefined);
    const cronFailed = vi.fn().mockResolvedValue(undefined);

    const fiber = scheduleTask(
      {
        name: "resilient-task",
        expression: "* * * * *",
        run: async () => {
          runs++;
          return { runs };
        },
        checkIn: true,
      },
      {
        startCheckInFn: () => ({ cronCompleted, cronFailed }),
        schedule: Schedule.spaced("15 millis"),
      },
    );

    try {
      await vi.waitFor(() => expect(runs).toBeGreaterThanOrEqual(2), {
        timeout: 1_000,
      });
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }

    expect(cronFailed).toHaveBeenCalledTimes(1);
  });

  test("keeps running when starting the check-in throws", async () => {
    let runs = 0;

    const fiber = scheduleTask(
      {
        name: "check-in-start-throws",
        expression: "* * * * *",
        run: async () => {
          runs++;
          return { runs };
        },
        checkIn: true,
      },
      {
        startCheckInFn: () => {
          throw new Error("sentry unavailable");
        },
        schedule: Schedule.spaced("15 millis"),
      },
    );

    try {
      await vi.waitFor(() => expect(runs).toBeGreaterThanOrEqual(2), {
        timeout: 1_000,
      });
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }

    expect(captureExceptionMock).not.toHaveBeenCalled();
  });
});
