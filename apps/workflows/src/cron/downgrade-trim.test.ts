import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  trim: vi.fn(),
  owners: vi.fn(),
  planTrimmed: vi.fn(),
  memberRemoved: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@openstatus/services/workspace", () => ({
  listExpiredDowngradeGraces: mocks.list,
  trimExpiredDowngrade: mocks.trim,
  listWorkspaceOwners: mocks.owners,
}));
vi.mock("@openstatus/emails", () => ({
  billingRecipients: (emails: string[]) => emails,
  sendPlanTrimmed: mocks.planTrimmed,
  sendMemberRemoved: mocks.memberRemoved,
}));
vi.mock("@sentry/node", () => ({ captureException: mocks.captureException }));

import { runDowngradeTrimTick } from "./downgrade-trim";

const result = (id: number, pagesDeleted: string[] = ["Second"]) => ({
  workspace: { id, slug: `ws-${id}`, name: null },
  previousPlan: "team",
  trimAt: new Date(1_000),
  trimmed: {
    monitorsDeactivated: 0,
    pagesDeleted,
    keptPageTitle: "Kept",
    notificationsDeleted: 0,
    invitationsDeleted: 0,
    membersRemovedCount: 0,
    membersRemoved: [],
  },
});

describe("runDowngradeTrimTick", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.owners.mockResolvedValue([{ id: 1, email: "o@example.test" }]);
  });

  test("one failing workspace does not stop the rest", async () => {
    mocks.list.mockResolvedValue([1, 2, 3]);
    mocks.trim
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(result(3));

    expect(await runDowngradeTrimTick()).toEqual({
      expired: 3,
      trimmed: 1,
      failed: 1,
    });
    expect(mocks.planTrimmed).toHaveBeenCalledTimes(1);
    expect(mocks.planTrimmed.mock.calls[0][0]).toMatchObject({
      to: ["o@example.test"],
      idempotencyKey: "downgrade-trim:3:1000:plan-trimmed",
    });
  });

  test("a mail failure does not count as a failed trim", async () => {
    mocks.list.mockResolvedValue([1]);
    mocks.trim.mockResolvedValue(result(1));
    mocks.planTrimmed.mockRejectedValue(new Error("resend is down"));

    expect(await runDowngradeTrimTick()).toMatchObject({
      trimmed: 1,
      failed: 0,
    });
    expect(mocks.memberRemoved).toHaveBeenCalledTimes(1);
    expect(mocks.captureException).toHaveBeenCalledTimes(1);
  });
});
