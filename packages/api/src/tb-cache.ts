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

// External-status snapshots are polled by a cron every few minutes.
const EXTERNAL_STATUS_TTL = 60;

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
