import { cachedRead } from "./read-cache";
import { tb } from "./tb";

const KEY_PREFIX = "tb:v2";

/** `cachedRead` for a Tinybird pipe, under the Tinybird key prefix. */
export function cachedPipe<Params, Result>(
  name: string,
  pipe: (params: Params) => Promise<Result>,
  ttlSeconds: number,
): (params: Params) => Promise<Result> {
  return cachedRead(`${KEY_PREFIX}:${name}`, pipe, ttlSeconds);
}

// Half of the 60s a `/status` page may lag: the CDN holds the page for the
// other half (`STATUS_CDN_CACHE` in apps/web/next.config.ts).
const EXTERNAL_STATUS_TTL = 30;

export const cachedExternalStatusLatest = cachedPipe(
  "externalStatusLatest",
  tb.externalStatusLatest,
  EXTERNAL_STATUS_TTL,
);

export const cachedExternalStatusHistory = cachedPipe(
  "externalStatusHistory",
  tb.externalStatusHistory,
  EXTERNAL_STATUS_TTL,
);

export const cachedExternalStatusComponentHistory = cachedPipe(
  "externalStatusComponentHistory",
  tb.externalStatusComponentHistory,
  EXTERNAL_STATUS_TTL,
);
