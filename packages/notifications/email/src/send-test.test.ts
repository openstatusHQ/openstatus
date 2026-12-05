import "./test-preload.ts";
import { EmailClient } from "@openstatus/emails/src/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { TEST_EMAIL_LIMIT, TestEmailRateLimitError, sendTest } from "./index";

function counterClient() {
  const counts = new Map<string, number>();
  const ttls = new Map<string, number>();
  return {
    counts,
    ttls,
    eval: vi.fn(async (_script: string, keys: string[], args: unknown[]) =>
      keys.map((key) => {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (count === 1) ttls.set(key, Number(args[0]));
        return count;
      }),
    ),
  };
}

describe("sendTest", () => {
  let sendMonitorAlert: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    sendMonitorAlert = vi
      .spyOn(EmailClient.prototype, "sendMonitorAlert")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    sendMonitorAlert.mockRestore();
  });

  test("sends a sample alert to the given address", async () => {
    await sendTest(
      { email: "ops@example.com", workspaceId: 1 },
      counterClient(),
    );

    expect(sendMonitorAlert).toHaveBeenCalledTimes(1);
    const args = sendMonitorAlert.mock.calls[0][0];
    expect(args.to).toBe("ops@example.com");
    expect(args.name).toBe("openstatus test");
  });

  test("caps sends per workspace per hour", async () => {
    const client = counterClient();
    for (let i = 0; i < TEST_EMAIL_LIMIT; i++) {
      await sendTest({ email: "ops@example.com", workspaceId: 1 }, client);
    }

    await expect(
      sendTest({ email: "ops@example.com", workspaceId: 1 }, client),
    ).rejects.toBeInstanceOf(TestEmailRateLimitError);
    expect(sendMonitorAlert).toHaveBeenCalledTimes(TEST_EMAIL_LIMIT);
    expect(client.ttls.get("ratelimit:test-email:ws:1")).toBe(3600);

    // another workspace has its own budget
    await sendTest({ email: "ops@example.com", workspaceId: 2 }, client);
    expect(sendMonitorAlert).toHaveBeenCalledTimes(TEST_EMAIL_LIMIT + 1);
  });

  test("sends without a cap when no Redis is configured", async () => {
    for (let i = 0; i <= TEST_EMAIL_LIMIT; i++) {
      await sendTest({ email: "ops@example.com", workspaceId: 1 }, undefined);
    }
    expect(sendMonitorAlert).toHaveBeenCalledTimes(TEST_EMAIL_LIMIT + 1);
  });
});
