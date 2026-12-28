import { describe, expect, it } from "vitest";

import { describeDeletedLater, describeSwitchedOff } from "./downgrade";

describe("describeSwitchedOff", () => {
  it("lists what comes back", () => {
    expect(
      describeSwitchedOff({
        monitors: 2,
        customDomains: ["status.acme.dev"],
        sso: true,
      }),
    ).toBe("2 monitors, status.acme.dev, SAML SSO");
  });

  it("is empty when nothing went off", () => {
    expect(
      describeSwitchedOff({ monitors: 0, customDomains: [], sso: false }),
    ).toBe("");
  });
});

describe("describeDeletedLater", () => {
  it("names the pages and counts the rest", () => {
    expect(
      describeDeletedLater({
        pages: ["Acme API", "Acme EU"],
        members: 1,
        invitations: 2,
        notifications: 3,
      }),
    ).toBe(
      "2 status pages (Acme API, Acme EU), 1 member, 2 pending invitations, 3 notification channels",
    );
  });
});
