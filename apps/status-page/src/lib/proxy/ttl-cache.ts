/**
 * Remember a lookup per key for `ttlMs`, in this instance only. A miss
 * (`null`) is never kept, so a page created a moment ago resolves at once.
 */
export function ttlCache<T>(
  load: (key: string) => Promise<T | null>,
  {
    ttlMs,
    max,
    now = Date.now,
  }: { ttlMs: number; max: number; now?: () => number },
): (key: string) => Promise<T | null> {
  const entries = new Map<string, { value: T; expiresAt: number }>();

  return async (key) => {
    const hit = entries.get(key);
    if (hit && hit.expiresAt > now()) return hit.value;

    const value = await load(key);
    entries.delete(key);
    if (value === null) return null;

    if (entries.size >= max) {
      const oldest = entries.keys().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    entries.set(key, { value, expiresAt: now() + ttlMs });
    return value;
  };
}
