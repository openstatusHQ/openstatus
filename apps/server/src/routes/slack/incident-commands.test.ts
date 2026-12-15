import { ServiceError } from "@openstatus/services";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { mockPostConfirmationCard, mockGetIncidentBySlackChannel } = vi.hoisted(
  () => ({
    mockPostConfirmationCard: vi.fn(),
    mockGetIncidentBySlackChannel: vi.fn(),
  }),
);

vi.mock("./confirmation-card", () => ({
  postConfirmationCard: mockPostConfirmationCard,
}));

vi.mock("@openstatus/services/incident", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@openstatus/services/incident")>();
  return {
    ...actual,
    getIncidentBySlackChannel: mockGetIncidentBySlackChannel,
  };
});

import {
  parseDeclare,
  parseTarget,
  runIncidentCommand,
} from "./incident-commands";

describe("parseDeclare", () => {
  test("title with a severity flag anywhere", () => {
    expect(parseDeclare(["API", "down", "--sev", "critical"])).toEqual({
      title: "API down",
      severity: "critical",
    });
    expect(parseDeclare(["--severity", "MINOR", "Slow", "search"])).toEqual({
      title: "Slow search",
      severity: "minor",
    });
  });

  test("defaults to major and ignores an unknown severity", () => {
    expect(parseDeclare(["Checkout", "--sev", "huge"])).toEqual({
      title: "Checkout",
      severity: "major",
    });
  });
});

describe("parseTarget", () => {
  test("leading #id or number names the incident", () => {
    expect(parseTarget(["#12", "rolled", "back"])).toEqual({
      id: 12,
      rest: "rolled back",
    });
    expect(parseTarget(["7"])).toEqual({ id: 7, rest: "" });
  });

  test("otherwise everything is the note", () => {
    expect(parseTarget(["rolled", "back"])).toEqual({
      id: null,
      rest: "rolled back",
    });
  });
});

describe("runIncidentCommand", () => {
  const baseArgs = {
    teamId: "T123",
    channelId: "C123",
    resolved: {
      workspace: { id: 1 } as never,
      botToken: "xoxb-test",
    } as never,
    actor: {
      type: "slack",
      teamId: "T123",
      slackUserId: "U123",
      userId: 1,
    } as never,
    config: {} as never,
  };

  beforeEach(() => {
    mockPostConfirmationCard.mockReset();
    mockGetIncidentBySlackChannel.mockReset();
    mockGetIncidentBySlackChannel.mockResolvedValue(undefined);
  });

  test("catches ServiceError from postCard on declare", async () => {
    mockPostConfirmationCard.mockRejectedValueOnce(
      new ServiceError("FORBIDDEN", "Not allowed to declare incidents."),
    );

    const reply = await runIncidentCommand({
      ...baseArgs,
      words: ["declare", "API", "down"],
    });

    expect(reply).toBe(":x: Not allowed to declare incidents.");
  });

  test("catches ServiceError from postCard on status change", async () => {
    mockPostConfirmationCard.mockRejectedValueOnce(
      new ServiceError("NOT_FOUND", "Incident #12 not found."),
    );

    const reply = await runIncidentCommand({
      ...baseArgs,
      words: ["resolve", "#12"],
    });

    expect(reply).toBe(":x: Incident #12 not found.");
  });
});
