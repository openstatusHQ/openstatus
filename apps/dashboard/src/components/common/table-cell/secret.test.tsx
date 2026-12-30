import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MASK } from "@/lib/mask";

import { TableCellSecret } from "./secret";

const TOKEN = "example_token_51NzQx8KfXo2yWvR4mT7pL9";

describe("TableCellSecret", () => {
  it("keeps the value out of the markup while masked", () => {
    const html = renderToStaticMarkup(
      <TableCellSecret value={TOKEN} visible="end" />,
    );
    expect(html).not.toContain(TOKEN);
    expect(html).not.toContain("title=");
    expect(html).toContain(`${MASK}7pL9`);
  });

  it("labels its buttons and publishes its slots", () => {
    const html = renderToStaticMarkup(<TableCellSecret value={TOKEN} />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Show value"');
    expect(html).toContain('aria-label="Copy value"');
    for (const slot of ["", "-value", "-toggle", "-copy"]) {
      expect(html).toContain(`data-slot="table-cell-secret${slot}"`);
    }
  });
});
