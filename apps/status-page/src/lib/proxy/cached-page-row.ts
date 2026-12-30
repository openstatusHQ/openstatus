import {
  getPublicStatusPageIndexing,
  getPublicStatusPageProxyRow,
  type PublicStatusPageIndexing,
  type PublicStatusPageProxyRow,
} from "@openstatus/services/public-status-page";

// A stale row delays a redirect or a new domain. Page content is safe: every read
// behind the proxy checks access again. Only the badge trusts the cached access
// type, so a newly gated page can keep showing its status until the caches expire.
const DEFAULT_TTL_MS = 30_000;
const DEFAULT_MAX_ENTRIES = 2_000;

type CacheEntry<T> = {
  value: T;
  loadedAt: number;
};

export type TtlCacheResult<T> = {
  value: T;
  fromCache: boolean;
};

/**
 * Per-isolate short-TTL LRU cache with negative caching and in-flight
 * deduplication. Disabled under `NODE_ENV === "test"` by default so unit tests
 * that mutate fixtures never observe stale entries across cases.
 */
export function createTtlCache<T>(
  loader: (key: string) => Promise<T>,
  opts: {
    ttlMs?: number;
    maxEntries?: number;
    now?: () => number;
    enabled?: () => boolean;
  } = {},
) {
  const ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = opts.now ?? Date.now;
  const enabled = opts.enabled ?? (() => process.env.NODE_ENV !== "test");

  const entries = new Map<string, CacheEntry<T>>();
  const inflight = new Map<string, Promise<T>>();

  function readCached(
    normalizedKey: string,
    maxAgeMs: number,
  ): TtlCacheResult<T> | null {
    const entry = entries.get(normalizedKey);
    if (!entry) return null;
    const age = now() - entry.loadedAt;
    if (age >= ttlMs) entries.delete(normalizedKey);
    if (age >= maxAgeMs) return null;
    // Refresh insertion order for LRU eviction.
    entries.delete(normalizedKey);
    entries.set(normalizedKey, entry);
    return { value: entry.value, fromCache: true };
  }

  function writeCached(normalizedKey: string, value: T) {
    if (entries.has(normalizedKey)) {
      entries.delete(normalizedKey);
    } else if (entries.size >= maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey !== undefined) {
        entries.delete(oldestKey);
      }
    }
    entries.set(normalizedKey, { value, loadedAt: now() });
  }

  async function get(
    rawKey: string,
    callOpts: { maxAgeMs?: number } = {},
  ): Promise<TtlCacheResult<T>> {
    const key = rawKey.trim().toLowerCase();
    if (!enabled()) {
      return { value: await loader(key), fromCache: false };
    }

    const hit = readCached(key, Math.min(callOpts.maxAgeMs ?? ttlMs, ttlMs));
    if (hit) return hit;

    const existing = inflight.get(key);
    if (existing) {
      return { value: await existing, fromCache: true };
    }

    const promise = loader(key)
      .then((value) => {
        writeCached(key, value);
        return value;
      })
      .finally(() => {
        if (inflight.get(key) === promise) {
          inflight.delete(key);
        }
      });

    inflight.set(key, promise);
    return { value: await promise, fromCache: false };
  }

  function clear() {
    entries.clear();
    inflight.clear();
  }

  return { get, clear };
}

const proxyRowCache = createTtlCache<PublicStatusPageProxyRow | null>((slug) =>
  getPublicStatusPageProxyRow({ input: { slug } }),
);

const indexingRowCache = createTtlCache<PublicStatusPageIndexing | null>(
  (slug) => getPublicStatusPageIndexing({ input: { slug } }),
);

export async function getCachedProxyPageRow(
  slug: string,
  opts?: { maxAgeMs?: number },
): Promise<{ row: PublicStatusPageProxyRow | null; fromCache: boolean }> {
  const result = await proxyRowCache.get(slug, opts);
  return { row: result.value, fromCache: result.fromCache };
}

export async function getCachedPageIndexing(
  slug: string,
): Promise<PublicStatusPageIndexing | null> {
  const result = await indexingRowCache.get(slug);
  return result.value;
}
