import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { ImageResponse } from "next/og";

import { auth } from "@/lib/auth";
import {
  SHARE_SIZES,
  type ShareLook,
  parseShareLook,
} from "@/lib/share/options";

import { ShareCard, type ShareCardContent } from "./card";
import { shareFonts } from "./fonts";

/**
 * A share image route in one call. `content` fetches through tRPC and returns
 * what the card holds, or a `Response` to refuse (a plan limit, nothing to
 * show). The session check, the look, the frame, the PNG and the error
 * statuses are handled here, so a new image is a `route.tsx` with its data and
 * one plot from `_lib`.
 *
 * `content` must load the thing the image is of (the monitor, the page)
 * through its workspace-scoped `get` before anything else it reads by that id:
 * that lookup is what refuses another workspace's id.
 */
export async function shareImage(
  req: Request,
  content: (
    options: ShareLook & {
      /** the route's own options; read them with `pick` and `pickNumber` */
      query: URLSearchParams;
    },
  ) => Promise<ShareCardContent | Response>,
) {
  // signed in or nothing: checked here, before any route code runs, so a new
  // image cannot forget it
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const query = new URL(req.url).searchParams;
  const look = parseShareLook(query);
  try {
    const card = await content({ ...look, query });
    if (card instanceof Response) return card;
    const image = new ImageResponse(
      <ShareCard
        {...card}
        size={look.size}
        theme={look.theme}
        note={drawnAt(look.timeZone)}
      />,
      { ...SHARE_SIZES[look.size], fonts: [...(await shareFonts())] },
    );
    // drawn before answering: a failed render is an error, not an empty 200
    return new Response(await image.arrayBuffer(), {
      headers: {
        "Content-Type": "image/png",
        // workspace data, so never a shared cache; a minute in the browser, so
        // the copy and the download are the image the preview showed
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (error) {
    // the procedures are workspace-scoped: an id of another workspace answers
    // with the procedure's own status, a 404 like an id that does not exist
    if (error instanceof TRPCError) {
      return new Response(error.message, {
        status: getHTTPStatusCodeFromError(error),
      });
    }
    throw error;
  }
}

/** When the image was drawn, to the minute and with its zone: the figures move. */
function drawnAt(timeZone: string) {
  return new Date().toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
