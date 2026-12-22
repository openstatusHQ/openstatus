import { beforeEach, describe, expect, test, vi } from "vitest";

const {
  sendCheckerTasksMock,
  isCheckerPublisherConfiguredMock,
  cronCompletedMock,
  cronFailedMock,
  runSentryCronMock,
  reportBackgroundErrorMock,
} = vi.hoisted(() => {
  const cronCompletedMock = vi.fn().mockResolvedValue(undefined);
  const cronFailedMock = vi.fn().mockResolvedValue(undefined);
  return {
    sendCheckerTasksMock: vi.fn(),
    isCheckerPublisherConfiguredMock: vi.fn(),
    cronCompletedMock,
    cronFailedMock,
    runSentryCronMock: vi.fn(() => ({
      cronCompleted: cronCompletedMock,
      cronFailed: cronFailedMock,
    })),
    reportBackgroundErrorMock: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("./checker", () => ({
  sendCheckerTasks: sendCheckerTasksMock,
  isCheckerPublisherConfigured: isCheckerPublisherConfiguredMock,
}));
vi.mock("../lib/sentry", () => ({
  runSentryCron: runSentryCronMock,
  reportBackgroundError: reportBackgroundErrorMock,
}));

import { env } from "../env";
import { cronRouter, drainCheckerDispatches } from "./index";

describe("cronRouter /checker/:period", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("marks cronFailed when all publishes fail", async () => {
    isCheckerPublisherConfiguredMock.mockReturnValue(true);
    sendCheckerTasksMock.mockResolvedValue({
      success: 0,
      failed: 5,
      invalid: 0,
      held: 0,
      skipped: false,
    });

    const res = await cronRouter.request("/checker/1m", {
      headers: { authorization: env().CRON_SECRET },
    });
    expect(res.status).toBe(200);
    await drainCheckerDispatches(1_000);

    expect(runSentryCronMock).toHaveBeenCalledWith("1m");
    expect(reportBackgroundErrorMock).toHaveBeenCalledTimes(1);
    expect(cronFailedMock).toHaveBeenCalledTimes(1);
    expect(cronCompletedMock).not.toHaveBeenCalled();
  });

  test("reports held monitors without failing the cron", async () => {
    isCheckerPublisherConfiguredMock.mockReturnValue(true);
    sendCheckerTasksMock.mockResolvedValue({
      success: 3,
      failed: 0,
      invalid: 0,
      held: 2,
      skipped: false,
    });

    await cronRouter.request("/checker/1m", {
      headers: { authorization: env().CRON_SECRET },
    });
    await drainCheckerDispatches(1_000);

    expect(reportBackgroundErrorMock).toHaveBeenCalledWith(
      expect.stringContaining("held 2 monitors"),
    );
    expect(cronCompletedMock).toHaveBeenCalledTimes(1);
    expect(cronFailedMock).not.toHaveBeenCalled();
  });

  test("skips Sentry check-in when publisher is unconfigured", async () => {
    isCheckerPublisherConfiguredMock.mockReturnValue(false);

    const res = await cronRouter.request("/checker/1m", {
      headers: { authorization: env().CRON_SECRET },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: "1m", skipped: true });
    await drainCheckerDispatches(1_000);

    expect(runSentryCronMock).not.toHaveBeenCalled();
    expect(sendCheckerTasksMock).not.toHaveBeenCalled();
  });
});
