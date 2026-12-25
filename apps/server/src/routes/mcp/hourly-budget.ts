import { getLogger } from "@logtape/logtape";
import { Redis, incrWithTtl } from "@openstatus/upstash";

import { env } from "@/env";

const logger = getLogger("api-server");

// Redis is optional when self-hosting, and the shared client retries for about
// 4 s when nothing answers. This one retries once, without a wait.
const redis = env.UPSTASH_REDIS_REST_URL
  ? Redis.fromEnv({ retry: false })
  : null;

/** Counts this call against `key`. Without a working Redis there is no cap. */
export async function isOverHourlyBudget(
  key: string,
  max: number,
): Promise<boolean> {
  if (!redis) return false;
  try {
    const [count] = await incrWithTtl(redis, [key], 60 * 60);
    return count > max;
  } catch (error) {
    // Redis unavailable: allow the call rather than block every create.
    logger.warn("MCP budget unavailable, allowing call", {
      key,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
