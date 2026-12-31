import { describe, expect, test } from "vitest";

import { REDACTED, redactSecrets } from "./redact";

describe("redactSecrets", () => {
  test("redacts on-call Expo push tokens from audit snapshots", () => {
    const snapshot = {
      installationId: "install-1",
      expoPushToken: "ExponentPushToken[secret]",
    };

    expect(redactSecrets("oncall_device", snapshot)).toEqual({
      installationId: "install-1",
      expoPushToken: REDACTED,
    });
  });
});
