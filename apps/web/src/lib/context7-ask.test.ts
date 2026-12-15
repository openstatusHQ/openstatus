import { describe, expect, test } from "vitest";

import {
  CONTEXT7_ASK_ENDPOINT,
  CONTEXT7_ASK_MARKDOWN_SECTION,
  withContext7AskSection,
} from "./context7-ask";

describe("Context7 Ask", () => {
  test("builds the search URL from the single endpoint constant", () => {
    expect(CONTEXT7_ASK_ENDPOINT).toBe(
      "https://context7.com/api/v2/ask?siteKey=ask_ba980b943a05081e8e892aa2",
    );
  });

  test("keeps YAML frontmatter first on a content page", () => {
    const body = withContext7AskSection("---\ntitle: X\n---\n\n# X\n");

    expect(body.startsWith("---\ntitle: X\n---\n")).toBe(true);
    expect(body).toContain(CONTEXT7_ASK_MARKDOWN_SECTION);
    expect(body.indexOf("## Search")).toBeLessThan(body.indexOf("# X"));
  });

  test("prefixes a markdown page without frontmatter", () => {
    expect(withContext7AskSection("# 404")).toBe(
      `${CONTEXT7_ASK_MARKDOWN_SECTION}\n\n# 404`,
    );
  });
});
