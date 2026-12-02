import { describe, expect, it } from "vitest";

import { resolveRedirect } from "./redirect";

const baseUrl = "https://acme.openstatus.dev";

describe("resolveRedirect", () => {
  it("keeps an absolute url on the request host", () => {
    expect(
      resolveRedirect({
        url: "https://status.acme.com/events",
        baseUrl: "https://status.acme.com",
        host: "status.acme.com",
      }),
    ).toBe("https://status.acme.com/events");
  });

  it("keeps a custom domain that differs from baseUrl when it is the request host", () => {
    expect(
      resolveRedirect({
        url: "https://status.acme.com",
        baseUrl,
        host: "status.acme.com",
      }),
    ).toBe("https://status.acme.com/");
  });

  it("rejects baseUrl's host when the request came in on a custom domain", () => {
    expect(
      resolveRedirect({
        url: "https://acme.openstatus.dev/events",
        baseUrl,
        host: "status.acme.com",
      }),
    ).toBe("https://status.acme.com/");
  });

  it("resolves a relative path against the request host", () => {
    expect(
      resolveRedirect({ url: "/login", baseUrl, host: "status.acme.com" }),
    ).toBe("https://status.acme.com/login");
  });

  it("falls back to baseUrl when there is no host", () => {
    expect(resolveRedirect({ url: "/events", baseUrl })).toBe(
      "https://acme.openstatus.dev/events",
    );
  });

  it("uses the first entry of a comma-separated forwarded host", () => {
    expect(
      resolveRedirect({
        url: "/events",
        baseUrl,
        host: "status.acme.com, proxy.internal",
      }),
    ).toBe("https://status.acme.com/events");
  });

  it("falls back to baseUrl when the host header is malformed", () => {
    expect(
      resolveRedirect({ url: "/events", baseUrl, host: "user@a.com" }),
    ).toBe("https://acme.openstatus.dev/events");
    expect(resolveRedirect({ url: "/events", baseUrl, host: "a.com/x" })).toBe(
      "https://acme.openstatus.dev/events",
    );
  });

  it("normalizes case and default ports on the host header", () => {
    expect(
      resolveRedirect({
        url: "https://status.acme.com/events",
        baseUrl,
        host: "Status.Acme.com:443",
      }),
    ).toBe("https://status.acme.com/events");
  });

  it("keeps the port for local subdomains", () => {
    expect(
      resolveRedirect({
        url: "http://acme.localhost:3000",
        baseUrl: "http://acme.localhost:3000",
        host: "acme.localhost:3000",
      }),
    ).toBe("http://acme.localhost:3000/");
  });

  it.each([
    "https://example.com",
    "https://example.com/acme.openstatus.dev",
    "//example.com",
    "/\\example.com",
    "https://acme.openstatus.dev.example.com",
    "http://acme.openstatus.dev/events",
    "javascript:alert(1)",
  ])("rejects %s", (url) => {
    expect(resolveRedirect({ url, baseUrl, host: "acme.openstatus.dev" })).toBe(
      "https://acme.openstatus.dev/",
    );
  });
});
