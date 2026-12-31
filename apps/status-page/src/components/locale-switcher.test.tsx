import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LocaleSwitcher, localeHref } from "./locale-switcher";

describe("LocaleSwitcher", () => {
  it("renders nothing for a single-locale page", () => {
    expect(renderToStaticMarkup(<LocaleSwitcher pageLocales={["en"]} />)).toBe(
      "",
    );
    expect(renderToStaticMarkup(<LocaleSwitcher pageLocales={null} />)).toBe(
      "",
    );
    expect(renderToStaticMarkup(<LocaleSwitcher />)).toBe("");
  });

  it("renders a skeleton before mount on a multi-locale page", () => {
    expect(
      renderToStaticMarkup(<LocaleSwitcher pageLocales={["en", "fr"]} />),
    ).toContain('data-slot="status-locale-switcher-skeleton"');
  });
});

describe("localeHref", () => {
  it("keeps the selected events tab when changing locale on a hostname", () => {
    expect(
      localeHref(
        new URL("https://acme.openstatus.dev/events?tab=maintenances"),
        "acme",
        "en",
        "fr",
      ),
    ).toBe("/fr/events?tab=maintenances");
  });

  it("keeps query and fragment on the return to the default locale", () => {
    expect(
      localeHref(
        new URL("https://acme.openstatus.dev/fr/monitors/42?tab=uptime#chart"),
        "acme",
        "en",
        "en",
      ),
    ).toBe("/monitors/42?tab=uptime#chart");
  });

  it("keeps slug, query and fragment for pathname routing", () => {
    expect(
      localeHref(
        new URL(
          "https://openstatus.dev/acme/fr/events?tab=maintenances#history",
        ),
        "acme",
        "en",
        "en",
      ),
    ).toBe("/acme/en/events?tab=maintenances#history");
  });

  it("does not add query or fragment delimiters when absent", () => {
    expect(
      localeHref(
        new URL("https://acme.openstatus.dev/fr/events"),
        "acme",
        "en",
        "en",
      ),
    ).toBe("/events");
  });
});
