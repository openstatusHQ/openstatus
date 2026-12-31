import { type NextRequest, NextResponse } from "next/server";

import {
  notFoundMarkdown,
  statusDirectoryGoneMarkdown,
} from "@/content/agent-recovery";
import { convertMdxToMarkdown } from "@/content/convert";
import { generateOssFriendsMarkdown } from "@/content/oss-friends";
import { resolveContent } from "@/content/utils/resolve";
import { withContext7AskSection } from "@/lib/context7-ask";

export const runtime = "nodejs"; // Need fs access for content loading

/**
 * `next.config.ts` rewrites any path here when the request asks for
 * `text/markdown`, so these bodies are one of two representations of the same
 * URL. Without `Vary: Accept` a CDN can hand the cached markdown to a browser
 * asking for HTML, or the reverse.
 */
const MARKDOWN_HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  Vary: "Accept, Accept-Encoding",
};

/**
 * GET handler for markdown content negotiation
 * Serves clean markdown when Accept: text/markdown header is present
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  try {
    // Extract pathname from catch-all params
    const { path: pathSegments } = await params;
    const pathname = pathSegments ? `/${pathSegments.join("/")}` : "/";

    // The `/status` directory was removed; see `app/status/[[...path]]`.
    if (pathSegments?.[0] === "status") {
      return new NextResponse(
        withContext7AskSection(statusDirectoryGoneMarkdown()),
        {
          status: 410,
          headers: {
            ...MARKDOWN_HEADERS,
            "Cache-Control": "public, max-age=3600, s-maxage=86400",
            "X-Robots-Tag": "noindex",
            "X-Content-Source": "gone",
          },
        },
      );
    }

    if (pathname === "/oss-friends") {
      return new NextResponse(
        withContext7AskSection(await generateOssFriendsMarkdown()),
        {
          status: 200,
          headers: {
            ...MARKDOWN_HEADERS,
            "Cache-Control":
              "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
            "X-Content-Source": "oss-friends",
          },
        },
      );
    }

    // Resolve content (MDX or listing)
    const result = resolveContent(pathname);

    if (!result) {
      // A dead link is where an agent most needs a way back, so the 404 body
      // is markdown pointing at the sitemap, llms.txt and the API description
      // rather than a bare status line.
      return new NextResponse(
        withContext7AskSection(notFoundMarkdown(pathname)),
        {
          status: 404,
          headers: {
            ...MARKDOWN_HEADERS,
            "Cache-Control": "public, max-age=60, s-maxage=60",
            "X-Content-Source": "not-found",
          },
        },
      );
    }

    let markdown: string;
    let contentSource: string;

    // Handle based on content type
    if (result.type === "mdx") {
      // Convert MDX to markdown with metadata for frontmatter
      markdown = convertMdxToMarkdown(result.data);
      contentSource = "mdx";
    } else {
      // Use pre-generated listing
      markdown = result.data;
      contentSource = "listing";
    }

    // Return with appropriate headers
    return new NextResponse(withContext7AskSection(markdown), {
      status: 200,
      headers: {
        ...MARKDOWN_HEADERS,
        "Cache-Control":
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
        "X-Content-Source": contentSource,
      },
    });
  } catch (error) {
    console.error("Error serving markdown:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

// Only allow GET requests
export async function POST() {
  return new NextResponse("Method Not Allowed", { status: 405 });
}

export async function PUT() {
  return new NextResponse("Method Not Allowed", { status: 405 });
}

export async function DELETE() {
  return new NextResponse("Method Not Allowed", { status: 405 });
}
