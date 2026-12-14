import { describe, expect, test } from "vitest";

import { PlausibleGoals, buildPlausibleRequest } from "./plausible";

const visitor = () =>
  new Headers({
    "user-agent": "Mozilla/5.0 (Macintosh)",
    "x-forwarded-for": "203.0.113.7, 10.0.0.1",
  });

describe("buildPlausibleRequest", () => {
  test("forwards the visitor so Plausible joins the marketing visit", () => {
    const request = buildPlausibleRequest({
      goal: PlausibleGoals.Signup,
      url: "https://app.openstatus.dev/signup",
      headers: visitor(),
    });

    expect(request?.headers).toEqual({
      "content-type": "application/json",
      "user-agent": "Mozilla/5.0 (Macintosh)",
      "x-forwarded-for": "203.0.113.7",
    });
    expect(request?.body).toEqual({
      domain: "openstatus.dev",
      name: "Signup",
      url: "https://app.openstatus.dev/signup",
      props: {},
    });
  });

  test("carries the first touch as props, referrer and campaign params", () => {
    const request = buildPlausibleRequest({
      goal: PlausibleGoals.Signup,
      url: "https://app.openstatus.dev/signup",
      headers: visitor(),
      attribution: {
        landing_host: "www.openstatus.dev",
        landing_path: "/compare/betterstack",
        landing_referrer: "www.google.com",
        ref: "compare-hero",
        utm_source: "newsletter",
      },
      props: { provider: "github", empty: undefined },
    });

    expect(request?.body).toEqual({
      domain: "openstatus.dev",
      name: "Signup",
      // `ref` is a CTA slot, not a source, so it stays out of the URL.
      url: "https://app.openstatus.dev/signup?utm_source=newsletter",
      referrer: "https://www.google.com",
      props: {
        landing_host: "www.openstatus.dev",
        landing_path: "/compare/betterstack",
        landing_referrer: "www.google.com",
        ref: "compare-hero",
        utm_source: "newsletter",
        provider: "github",
      },
    });
  });

  test("sends nothing from a self-hosted or lookalike host", () => {
    for (const url of [
      "https://status.example.com/signup",
      "https://notopenstatus.dev/signup",
      "http://localhost:3000/signup",
      "not a url",
    ]) {
      expect(
        buildPlausibleRequest({
          goal: PlausibleGoals.Signup,
          url,
          headers: visitor(),
        }),
      ).toBeUndefined();
    }
  });

  test("sends nothing without the visitor's IP and user agent", () => {
    for (const headers of [
      new Headers(),
      new Headers({ "user-agent": "Mozilla/5.0" }),
      new Headers({ "x-forwarded-for": "203.0.113.7" }),
    ]) {
      expect(
        buildPlausibleRequest({
          goal: PlausibleGoals.Upgrade,
          url: "https://app.openstatus.dev/settings/billing",
          headers,
        }),
      ).toBeUndefined();
    }
  });
});
