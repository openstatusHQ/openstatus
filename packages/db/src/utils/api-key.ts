import crypto from "node:crypto";

import bcrypt from "bcryptjs";

/**
 * Generates a new API key with token, prefix, and hash
 * @returns Object containing the full token, prefix for lookup, and SHA-256 hash
 */
export async function generateApiKey(): Promise<{
  token: string;
  prefix: string;
  hash: string;
}> {
  const randomBytes = crypto.randomBytes(16).toString("hex"); // 32 hex chars
  const token = `os_${randomBytes}`;
  const prefix = token.slice(0, 11); // "os_" (3 chars) + 8 hex chars = 11 total
  const hash = await bcrypt.hash(token, 10);
  return { token, prefix, hash };
}

/**
 * Hashes an API key token using bcrypt
 * @param token - The API key token to hash
 * @returns The bcrypt hash of the token
 */
export async function hashApiKey(token: string): Promise<string> {
  return bcrypt.hash(token, 10);
}

export const MAX_VERIFIED_TOKENS = 1_000;

// Stored bcrypt hash -> SHA-256 of the token that matched it. Only successes.
const verifiedTokens = new Map<string, Buffer>();
const pendingCompares = new Map<string, Promise<boolean>>();

async function compareAndRemember(
  token: string,
  storedHash: string,
  digest: Buffer,
): Promise<boolean> {
  const matches = await bcrypt.compare(token, storedHash);
  if (matches) {
    verifiedTokens.set(storedHash, digest);
    const [oldest] = verifiedTokens.keys();
    if (oldest && verifiedTokens.size > MAX_VERIFIED_TOKENS) {
      verifiedTokens.delete(oldest);
    }
  }
  return matches;
}

/**
 * Verifies an API key token against a stored hash
 * Supports both bcrypt hashes (new) and SHA-256 hashes (legacy) for migration
 * A match is remembered in-process, so read `storedHash` fresh on every call:
 * that read is what makes revocation and rotation take effect.
 * @param token - The API key token to verify
 * @param storedHash - The stored hash to verify against
 * @returns True if the token matches the hash
 */
export async function verifyApiKeyHash(
  token: string,
  storedHash: string,
): Promise<boolean> {
  // Check if it's a bcrypt hash (starts with $2a$, $2b$, or $2y$)
  if (storedHash.startsWith("$2")) {
    const digest = crypto.createHash("sha256").update(token).digest();
    const verified = verifiedTokens.get(storedHash);
    if (verified && crypto.timingSafeEqual(verified, digest)) return true;

    // The digest is part of the key: only the same token may share a result.
    const id = `${storedHash}:${digest.toString("base64")}`;
    let pending = pendingCompares.get(id);
    if (!pending) {
      pending = compareAndRemember(token, storedHash, digest).finally(() =>
        pendingCompares.delete(id),
      );
      pendingCompares.set(id, pending);
    }
    return pending;
  }

  // Unknown hash format
  return false;
}

/**
 * Determines if lastUsedAt should be updated based on debounce period
 * @param lastUsedAt - The last time the key was used (or null)
 * @param debounceMinutes - Minutes to wait before updating again (default: 5)
 * @param now - Reference time (default: wall clock); callers with an injected clock pass theirs
 * @returns True if lastUsedAt should be updated
 */
export function shouldUpdateLastUsed(
  lastUsedAt: Date | null,
  debounceMinutes = 5,
  now: Date = new Date(),
): boolean {
  if (!lastUsedAt) return true;
  const diffMs = now.getTime() - lastUsedAt.getTime();
  return diffMs > debounceMinutes * 60 * 1000;
}
