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
 * Wrap a read so identical calls share one query: concurrent calls in this
 * instance join the in-flight request, later ones read Redis for `ttlSeconds`.
 * Only for reads whose result doesn't depend on the viewer. Values go through
 * superjson so a hit keeps `Date`s exactly like a miss. A result `shouldCache`
 * rejects is returned but not stored.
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
    if (pending && now - pending.startedAt < INFLIGHT_MAX_AGE_MS) {
      // safe because every promise under `key` comes from this read with these params
      return pending.promise as Promise<Result>;
    }

    // A replaced hung read can still finish and overwrite a fresher entry; that
    // leaves data at most one TTL stale, which these public reads tolerate.
    // The loader's verdict, read by cacheThrough once the load has finished.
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
