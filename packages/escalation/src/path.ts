const BLOCKED_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

/** `es2021`-safe own-property check matching `Object.hasOwn` semantics. */
export function hasOwn(target: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function traverseNested(root: unknown, segments: readonly string[]): unknown {
  let current: unknown = root;
  for (const segment of segments) {
    if (BLOCKED_SEGMENTS.has(segment)) return undefined;
    if (current === null || typeof current !== "object") return undefined;
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined;
      const index = Number(segment);
      if (index < 0 || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!hasOwn(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * Resolves a dot-path safely against `root`.
 *
 * - Blocks `__proto__`, `constructor`, and `prototype` at every segment.
 * - Uses `Object.hasOwn` at every hop so inherited properties (e.g., `toString`)
 *   never leak through.
 * - For `attributes.<suffix>` and `trigger.attributes.<suffix>`, checks exact
 *   flat key match first so K8s/OTel/Prometheus/Sentry labels containing dots
 *   or slashes (e.g., `k8s.cluster.name`, `app.kubernetes.io/name`) resolve
 *   cleanly before falling back to nested dot traversal.
 */
export function resolveDotPath(
  root: Record<string, unknown>,
  path: string,
): unknown {
  const trimmed = path.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith("attributes.")) {
    const suffix = trimmed.slice("attributes.".length);
    if (!suffix) return undefined;
    if (BLOCKED_SEGMENTS.has(suffix)) return undefined;
    if (hasOwn(root, "attributes") && isRecord(root.attributes)) {
      if (hasOwn(root.attributes, suffix)) {
        return root.attributes[suffix];
      }
      return traverseNested(root.attributes, suffix.split("."));
    }
    return undefined;
  }

  if (trimmed.startsWith("trigger.attributes.")) {
    const suffix = trimmed.slice("trigger.attributes.".length);
    if (!suffix) return undefined;
    if (BLOCKED_SEGMENTS.has(suffix)) return undefined;
    if (
      hasOwn(root, "trigger") &&
      isRecord(root.trigger) &&
      hasOwn(root.trigger, "attributes") &&
      isRecord(root.trigger.attributes)
    ) {
      if (hasOwn(root.trigger.attributes, suffix)) {
        return root.trigger.attributes[suffix];
      }
      return traverseNested(root.trigger.attributes, suffix.split("."));
    }
    return undefined;
  }

  return traverseNested(root, trimmed.split("."));
}
