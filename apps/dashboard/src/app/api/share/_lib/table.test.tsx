import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ShareTable } from "./table";
import { SHARE_COLORS } from "./theme";

const rows = ["API", "Web", "Docs"].map((label) => ({
  label,
  cells: [{ text: "100%" }],
}));

// head 40 + three rows of 46
const render = (more?: string, height = 40 + 46 * 3) =>
  renderToStaticMarkup(
    <ShareTable
      width={800}
      height={height}
      labelWidth={300}
      corner="Component"
      head={["Dec"]}
      rows={rows}
      hidden={["more component", "more components"]}
      more={more}
      colors={SHARE_COLORS.dark}
    />,
  );

describe("ShareTable", () => {
  it("shows every row that fits", () => {
    const html = render();
    expect(html).toContain("Docs");
    expect(html).not.toContain("+ ");
  });

  it("gives up a row for the note on left-off columns", () => {
    const html = render("+ 6 earlier months");
    expect(html).not.toContain("Docs");
    expect(html).toContain("+ 1 more component · + 6 earlier months");
  });

  it("keeps every row when the note has a line of its own", () => {
    const html = render("+ 6 earlier months", 40 + 46 * 4);
    expect(html).toContain("Docs");
    expect(html).toContain("+ 6 earlier months");
    expect(html).not.toContain("more component");
  });
});
