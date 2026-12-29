import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import MobileOAuthCallbackPage from "./page";

describe("mobile OAuth callback page", () => {
  it("renders a static landing message without callback parameters", () => {
    const html = renderToStaticMarkup(<MobileOAuthCallbackPage />);

    expect(html).toContain("Open OpenStatus On-Call");
    expect(html).toContain(
      "Return to the OpenStatus On-Call app to finish signing in.",
    );
    expect(html).not.toContain("code=");
    expect(html).not.toContain("state=");
  });
});
