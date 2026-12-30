import { describe, expect, test } from "vitest";

import {
  parseAttribution,
  readAttributionCookie,
  sanitizeAttribution,
  serializeAttribution,
} from "./attribution";

describe("attribution", () => {
  test("keeps the first-touch keys and drops everything else", () => {
    expect(
      sanitizeAttribution({
        landing_host: "www.openstatus.dev",
        landing_path: "/pricing",
        landing_referrer: "news.ycombinator.com",
        ref: "home-hero",
        utm_source: "newsletter",
        utm_medium: "email",
        utm_campaign: "launch",
        utm_content: "footer",
        utm_term: "status page",
        email: "someone@example.com",
        empty: "",
      }),
    ).toEqual({
      landing_host: "www.openstatus.dev",
      landing_path: "/pricing",
      landing_referrer: "news.ycombinator.com",
      ref: "home-hero",
      utm_source: "newsletter",
      utm_medium: "email",
      utm_campaign: "launch",
      utm_content: "footer",
      utm_term: "status page",
    });
  });

  test("caps a value and ignores non-strings", () => {
    const out = sanitizeAttribution({ ref: "x".repeat(500), utm_source: 1 });
    expect(out.ref).toHaveLength(200);
    expect(out.utm_source).toBeUndefined();
  });

  test("reads the cookie the web app writes with document.cookie", () => {
    const value = encodeURIComponent(
      serializeAttribution({ landing_path: "/", ref: "home-hero" }),
    );
    expect(
      readAttributionCookie(`theme=dark; os_attr=${value}; other=1`),
    ).toEqual({ landing_path: "/", ref: "home-hero" });
  });

  test("a missing or broken cookie is an empty attribution", () => {
    expect(readAttributionCookie(null)).toEqual({});
    expect(readAttributionCookie("os_attr=%7Bnot-json")).toEqual({});
    expect(parseAttribution("%E0%A4%A")).toEqual({});
  });
});
