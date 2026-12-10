import { cacheThrough, redis } from "@openstatus/upstash";
import superjson, { type SuperJSONResult } from "superjson";

import { TINYBIRD_FALLBACK_TIMEOUT_MS } from "./router/statusPage.utils";

// An in-flight read older than the status page's fallback budget is treated as
// hung, so the next caller starts a fresh one instead of joining it.
const INFLIGHT_MAX_AGE_MS = TINYBIRD_FALLBACK_TIMEOUT_MS;
const inflight = new Map<
  string,
  { promise: Promise<unknown>; startedAt: number }
>();

/**
 * Share one read between identical calls: in flight within this instance, then
 * in Redis for `ttlSeconds`. Viewer-independent reads only; `Date`s survive a hit.
 */
export function cachedRead<Params, Result>(
  keyPrefix: string,
  load: (params: Params) => Promise<Result>,
  ttlSeconds: number,
  opts: { shouldCache?: (result: Result) => boolean } = {},
): (params: Params) => Promise<Result> {
  return (params) => {
    const key = `${keyPrefix}:${JSON.stringify(params)}`;
    const now = Date.now();
    const pending = inflight.get(key);
    // A hung read that is replaced may still finish and overwrite a fresher
    // entry: at most one TTL stale, which these public reads tolerate.
    if (pending && now - pending.startedAt < INFLIGHT_MAX_AGE_MS) {
      // safe because every promise under `key` comes from this read with these params
      return pending.promise as Promise<Result>;
    }

    // Set by the loader; cacheThrough reads it only after the load resolves.
    let cacheable = true;
    const promise = (
      process.env.UPSTASH_REDIS_REST_URL
        ? cacheThrough<SuperJSONResult>(
            redis,
            key,
            ttlSeconds,
            async () => {
              const result = await load(params);
              cacheable = opts.shouldCache?.(result) ?? true;
              return superjson.serialize(result);
            },
            { shouldCache: () => cacheable },
          ).then((stored) => superjson.deserialize<Result>(stored))
        : load(params)
    ).finally(() => {
      if (inflight.get(key)?.promise === promise) inflight.delete(key);
    });
    inflight.set(key, { promise, startedAt: now });
    return promise;
  };
}
