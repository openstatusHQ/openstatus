// Sets the global AsyncLocalStorage that the testing util expects from the runtime.
import "next/dist/server/node-environment-baseline";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { config } = await import("./proxy");

const runsProxy = (path: string) =>
  unstable_doesMiddlewareMatch({
    config,
    url: `https://acme.openstatus.dev${path}`,
  });

describe("proxy matcher", () => {
  test.each([
    "/",
    "/events",
    "/acme/en/monitors/1",
    "/acme/en/verify/x.js",
    "/acme/x.png",
    "/en/verify/x.js",
    "/monitors/1.md",
  ])("runs on %s", (path) => {
    expect(runsProxy(path)).toBe(true);
  });

  test.each([
    "/api/feed/rss",
    "/_next/static/chunk.js",
    "/favicon.ico",
    "/robots.txt",
    "/sitemap.xml",
    "/wp-login.php",
    "/fonts/CalSans-SemiBold.ttf",
    "/badge",
    "/acme/en/badge/v2",
    "/acme/feed/rss",
  ])("skips %s", (path) => {
    expect(runsProxy(path)).toBe(false);
  });
});
