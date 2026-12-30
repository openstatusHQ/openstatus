import { getLogger } from "@logtape/logtape";
import { getPublicPageStatusInputs } from "@openstatus/services/public-status-page";
import { Hono } from "hono";
import { endTime, setMetric, startTime } from "hono/timing";

const logger = getLogger("api-server");
import { Status, Tracker } from "@openstatus/tracker";
import { cacheThrough } from "@openstatus/upstash";

import { env } from "@/env";

import { cacheKeys } from "../../libs/cache-keys";
import { redis } from "../../libs/clients";

// TODO: include ratelimiting

export const status = new Hono();

status.get("/:slug", async (c) => {
  try {
    const { slug } = c.req.param();

    let cached = true;
    const load = async () => {
      cached = false;
      startTime(c, "database");
      const inputs = await getPublicPageStatusInputs({ slug });
      endTime(c, "database");
      return inputs ? new Tracker(inputs).currentStatus : Status.Unknown;
    };

    // Only public pages are ever written under this prefix, so a hit needs no
    // access check; a page made private can stay cached for up to the 60s TTL.
    const status = env.UPSTASH_REDIS_REST_URL
      ? await cacheThrough(redis, cacheKeys.pageStatus(slug), 60, load, {
          shouldCache: (value) => value !== Status.Unknown,
        })
      : await load();

    if (cached) setMetric(c, "OpenStatus-Cache", "HIT");

    return c.json({ status });
  } catch (e) {
    logger.error("Error in public status page", {
      error: e instanceof Error ? e.message : String(e),
      stack: e instanceof Error ? e.stack : undefined,
    });
    return c.json({ status: Status.Unknown });
  }
});
