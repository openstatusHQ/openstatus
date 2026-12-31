// Context7 Ask publishes a search endpoint for agents and verifies site
// ownership with the same key. Every place that advertises it reads from here.
const CONTEXT7_ASK_SITE_KEY = "ask_ba980b943a05081e8e892aa2";

export const CONTEXT7_ASK_ENDPOINT = `https://context7.com/api/v2/ask?siteKey=${CONTEXT7_ASK_SITE_KEY}`;

/** The endpoint with the query placeholder agents replace before calling it. */
export const CONTEXT7_ASK_SEARCH_URL = `${CONTEXT7_ASK_ENDPOINT}&query=<URL-encoded question>`;

export const CONTEXT7_ASK_VERIFICATION = {
  name: "context7-site-verification",
  content: CONTEXT7_ASK_SITE_KEY,
} as const;

export const CONTEXT7_ASK_LINK = `<${CONTEXT7_ASK_ENDPOINT}>; rel="search"; type="text/plain"; title="Search openstatus.dev"`;

const PAGE_INDEX =
  "Page index: https://www.openstatus.dev/llms.txt. Add .md to any page URL for its Markdown.";

const SEARCH_DESCRIPTION = `This site has a search endpoint: ${CONTEXT7_ASK_SEARCH_URL}. It returns documentation that answers the question, with a source link for each part. No API key is needed. If nothing matches, it says so.`;

export const CONTEXT7_ASK_PAGE_INDEX = PAGE_INDEX;
export const CONTEXT7_ASK_SEARCH_DESCRIPTION = SEARCH_DESCRIPTION;

/** llms.txt: the Search section, after the title and summary. */
export const CONTEXT7_ASK_LLMS_SECTION = `## Search\n\n${SEARCH_DESCRIPTION}`;

/** Markdown pages: the Search section, above the title. */
export const CONTEXT7_ASK_MARKDOWN_SECTION = `## Search\n\n${PAGE_INDEX}\n\n${SEARCH_DESCRIPTION}`;

/**
 * Prepends the Search section to a markdown body, keeping any YAML frontmatter
 * first so agents that parse it still see the metadata at the top.
 */
export function withContext7AskSection(markdown: string): string {
  if (markdown.startsWith("---\n")) {
    const end = markdown.indexOf("\n---\n", 4);
    if (end !== -1) {
      const insertAt = end + "\n---\n".length;
      return `${markdown.slice(0, insertAt)}\n${CONTEXT7_ASK_MARKDOWN_SECTION}\n\n${markdown.slice(insertAt)}`;
    }
  }
  return `${CONTEXT7_ASK_MARKDOWN_SECTION}\n\n${markdown}`;
}
