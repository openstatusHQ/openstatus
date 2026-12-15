import { convertMdxToMarkdown } from "@/content/convert";
import {
  PRODUCT_CONTEXT_MARKDOWN,
  PRODUCT_SUMMARY,
} from "@/content/llms-context";
import {
  type MDXData,
  getHomePage,
  getProductPages,
  getToolingPages,
  getUnrelatedPages,
  isIndexable,
} from "@/content/utils";
import { CONTEXT7_ASK_LLMS_SECTION } from "@/lib/context7-ask";

export const runtime = "nodejs";
export const revalidate = 3600;

function renderPage(page: MDXData): string {
  return convertMdxToMarkdown(page);
}

export function GET() {
  const pages: MDXData[] = [
    getHomePage(),
    ...getProductPages(),
    ...getToolingPages(),
    ...getUnrelatedPages().filter(isIndexable),
  ];

  const chunks = pages.map(renderPage);

  const intro = [
    "# openstatus — full content",
    "",
    `> ${PRODUCT_SUMMARY} Blog posts, changelog entries, guides, use cases, and comparisons live in [llms.txt](https://www.openstatus.dev/llms.txt) as links — not inlined here.`,
    "",
    CONTEXT7_ASK_LLMS_SECTION,
    "",
    PRODUCT_CONTEXT_MARKDOWN,
    "",
    "---",
    "",
  ].join("\n");

  const body = `${intro}${chunks.join("\n\n---\n\n")}\n`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control":
        "public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600",
    },
  });
}
