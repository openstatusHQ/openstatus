import type { ClaimedRow } from "@openstatus/outbox";
import {
  type AlertEventProcessPayload,
  alertEventProcess,
} from "@openstatus/services/alert/kinds";
import { describe, expect, test, vi } from "vitest";

import {
  type AlertEventHandlerDeps,
  attachAlertEventHandler,
  createAlertEventHandler,
  reportAlertEventDeadToSentry,
} from "./alert-event";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/node", () => sentry);

const ctx = { signal: new AbortController().signal };

const row: ClaimedRow<AlertEventProcessPayload> = {
  id: 1,
  kind: alertEventProcess.kind,
  dedupKey: "alert_event:11",
  orderingKey: "alert_source:3",
  subjectKey: "alert_source:3",
  workspaceId: 1,
  payload: { eventId: 11 },
  deliveryStatus: "pending",
  outcome: null,
  attempts: 1,
  nextAttemptAt: 0,
  deadlineAt: 0,
  lockedBy: "w",
  lockedUntil: 0,
  settledAt: null,
  lastError: null,
  createdAt: 0,
};

function handler(
  deps: Partial<AlertEventHandlerDeps> = {},
  outbox: { wake: (lane: "ingest" | "escalations") => void } = {
    wake: vi.fn(),
  },
) {
  return createAlertEventHandler(outbox, {
    process: vi.fn(),
    markFailed: vi.fn(async () => {}),
    reportDead: vi.fn(),
    ...deps,
  });
}

function deliver(
  process: AlertEventHandlerDeps["process"],
  deps: Partial<AlertEventHandlerDeps> = {},
  outbox: { wake: (lane: "ingest" | "escalations") => void } = {
    wake: vi.fn(),
  },
) {
  return handler({ process, ...deps }, outbox).deliver?.(row, undefined, ctx);
}

describe("attachAlertEventHandler", () => {
  test("attaches the kind on the ingest lane", () => {
    const outbox = { handle: vi.fn(), wake: vi.fn() };
    attachAlertEventHandler(outbox, {
      process: vi.fn(),
      markFailed: vi.fn(),
      reportDead: vi.fn(),
    });
    expect(outbox.handle.mock.calls.map((c) => [c[0].kind, c[0].lane])).toEqual(
      [[alertEventProcess.kind, "ingest"]],
    );
    expect(handler().timeoutMs).toBe(30_000);
  });
});

describe("alert event", () => {
  const result = { opened: 1, updated: 0, resolved: 0, ignored: 0 };

  test("a processed event is delivered", async () => {
    const wake = vi.fn();
    const process = vi.fn(async () => ({
      status: "processed" as const,
      result,
    }));
    expect(await deliver(process, {}, { wake })).toEqual({
      status: "delivered",
    });
    expect(process).toHaveBeenCalledWith({ eventId: 11 });
    expect(wake).not.toHaveBeenCalled();
  });

  test("wakes escalations when escalationsStarted is positive", async () => {
    const wake = vi.fn();
    const process = vi.fn(async () => ({
      status: "processed" as const,
      result,
      escalationsStarted: 2,
    }));
    expect(await deliver(process, {}, { wake })).toEqual({
      status: "delivered",
    });
    expect(wake).toHaveBeenCalledTimes(1);
    expect(wake).toHaveBeenCalledWith("escalations");
  });

  test("does not wake escalations when escalationsStarted is 0", async () => {
    const wake = vi.fn();
    const process = vi.fn(async () => ({
      status: "processed" as const,
      result,
      escalationsStarted: 0,
    }));
    expect(await deliver(process, {}, { wake })).toEqual({
      status: "delivered",
    });
    expect(wake).not.toHaveBeenCalled();
  });

  test("a failed event settles: a retry would not map it either", async () => {
    const process = vi.fn(async () => ({
      status: "failed" as const,
      result: null,
    }));
    expect(await deliver(process)).toEqual({ status: "delivered" });
  });

  test("a deleted event is skipped", async () => {
    expect(await deliver(vi.fn(async () => null))).toEqual({
      status: "skipped",
      reason: "event_not_found",
    });
  });

  test("an unexpected error is thrown for the outbox to retry", async () => {
    const process = vi.fn(async () => {
      throw new Error("SQLITE_BUSY");
    });
    await expect(deliver(process)).rejects.toThrow("SQLITE_BUSY");
  });
});

describe("dead alert event", () => {
  test("reports, fails the event, and skips a payload that did not parse", async () => {
    const markFailed = vi.fn(async () => {
      throw new Error("SQLITE_BUSY");
    });
    const reportDead = vi.fn();
    const { payload: _, ...raw } = row;
    const entries = [
      { row: { ...raw, payload: {} }, payload: null, error: "bad" },
      {
        row: { ...raw, payload: row.payload },
        payload: row.payload,
        error: "x",
      },
      {
        row: { ...raw, payload: { eventId: 12 } },
        payload: { eventId: 12 },
        error: "x",
      },
    ];
    await handler({ markFailed, reportDead }).onDead?.(entries);
    expect(reportDead).toHaveBeenCalledWith(entries);
    expect(markFailed.mock.calls).toEqual([
      [{ eventId: 11, error: "Processing failed repeatedly." }],
      [{ eventId: 12, error: "Processing failed repeatedly." }],
    ]);
  });
});

describe("reportAlertEventDeadToSentry", () => {
  test("one event per workspace, with the count and a sample", () => {
    sentry.captureException.mockClear();
    const { payload, ...raw } = row;
    const entries = [1, 2, 3].map((id) => ({
      row: { ...raw, id, workspaceId: id === 3 ? 2 : 1, payload },
      payload,
      error: "SQLITE_BUSY",
    }));

    reportAlertEventDeadToSentry(entries);

    const events = sentry.captureException.mock.calls.map((call) => call[1]);
    expect(events).toEqual([
      {
        tags: { kind: alertEventProcess.kind, workspace_id: "1" },
        extra: {
          count: 2,
          sample_outbox_ids: [1, 2],
          sample_final_errors: ["SQLITE_BUSY", "SQLITE_BUSY"],
        },
      },
      expect.objectContaining({
        tags: { kind: alertEventProcess.kind, workspace_id: "2" },
      }),
    ]);
  });
});
