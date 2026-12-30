import { describe, expect, it, test } from "vitest";

import { BASE_URL } from "./shared-metadata";
import { getJsonLDOrganization, seoThumbnail } from "./structured-data";

describe("getJsonLDOrganization", () => {
  test("publishes a postal address alongside the contact points", () => {
    const org = getJsonLDOrganization();
    // schema-dts types every node as `object | string`; narrow once.
    if (typeof org === "string") throw new Error("expected an Organization");

    expect(org.address).toEqual({
      "@type": "PostalAddress",
      streetAddress: "122 Rue Amelot",
      postalCode: "75011",
      addressLocality: "Paris",
      addressCountry: "FR",
    });
    expect(Array.isArray(org.contactPoint)).toBe(true);
  });
});

describe("seoThumbnail", () => {
  it("routes local images through the optimizer at 1200w", () => {
    expect(seoThumbnail("/assets/posts/a b.png")).toBe(
      `${BASE_URL}/_next/image?url=%2Fassets%2Fposts%2Fa%20b.png&w=1200&q=75`,
    );
  });

  it("leaves remote images alone", () => {
    expect(seoThumbnail("https://example.com/x.png")).toBe(
      "https://example.com/x.png",
    );
  });
});
