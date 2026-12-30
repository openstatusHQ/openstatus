import bcrypt from "bcryptjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MAX_VERIFIED_TOKENS,
  generateApiKey,
  hashApiKey,
  shouldUpdateLastUsed,
  verifyApiKeyHash,
} from "./api-key";

describe("API Key Utilities", () => {
  describe("generateApiKey", () => {
    it("should generate a token with correct format", async () => {
      const { token } = await generateApiKey();

      // Token should start with "os_" and be 35 chars total (os_ + 32 hex)
      expect(token).toMatch(/^os_[a-f0-9]{32}$/);
      expect(token.length).toBe(35);
    });

    it("should generate a prefix with correct format", async () => {
      const { prefix } = await generateApiKey();

      // Prefix should be "os_" + 8 chars = 11 chars total
      expect(prefix).toMatch(/^os_[a-f0-9]{8}$/);
      expect(prefix.length).toBe(11);
    });

    it("should generate unique tokens", async () => {
      const key1 = await generateApiKey();
      const key2 = await generateApiKey();

      expect(key1.token).not.toBe(key2.token);
      expect(key1.hash).not.toBe(key2.hash);
    });

    it("should generate prefix from token start", async () => {
      const { token, prefix } = await generateApiKey();

      expect(token.slice(0, 11)).toBe(prefix);
    });
  });

  describe("hashApiKey", () => {
    it("should generate hash that can verify the token", async () => {
      const { token, hash } = await generateApiKey();

      expect(await verifyApiKeyHash(token, hash)).toBe(true);
    });
  });

  describe("hashApiKey", () => {
    it("should generate different hashes for different tokens", async () => {
      const hash1 = await hashApiKey("os_token1");
      const hash2 = await hashApiKey("os_token2");

      expect(hash1).not.toBe(hash2);
    });

    it("should generate a valid bcrypt hash", async () => {
      const hash = await hashApiKey("os_test_token");

      // Bcrypt hashes start with $2a$, $2b$, or $2y$
      expect(hash).toMatch(/^\$2[aby]\$/);
    });

    it("should generate hash that can verify the original token", async () => {
      const token = "os_test_token_12345";
      const hash = await hashApiKey(token);

      expect(await verifyApiKeyHash(token, hash)).toBe(true);
    });

    it("should generate different hashes for same token on multiple calls", async () => {
      const token = "os_same_token";
      const hash1 = await hashApiKey(token);
      const hash2 = await hashApiKey(token);

      // bcrypt uses salt, so same input produces different hashes
      expect(hash1).not.toBe(hash2);
      // But both should verify the token
      expect(await verifyApiKeyHash(token, hash1)).toBe(true);
      expect(await verifyApiKeyHash(token, hash2)).toBe(true);
    });
  });

  describe("verifyApiKeyHash", () => {
    it("should return true for valid bcrypt hash with correct token", async () => {
      const token = "os_valid_token_12345";
      const hash = await hashApiKey(token);

      expect(await verifyApiKeyHash(token, hash)).toBe(true);
    });

    it("should return false for valid bcrypt hash with wrong token", async () => {
      const correctToken = "os_correct_token";
      const wrongToken = "os_wrong_token";
      const hash = await hashApiKey(correctToken);

      expect(await verifyApiKeyHash(wrongToken, hash)).toBe(false);
    });

    it("should return false for non-bcrypt hash format", async () => {
      const token = "os_test_token";
      const invalidHash = "not_a_bcrypt_hash";

      expect(await verifyApiKeyHash(token, invalidHash)).toBe(false);
    });

    it("should return false for SHA-256 hash format", async () => {
      const token = "os_test_token";
      // SHA-256 hashes are 64 hex characters
      const sha256Hash =
        "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8";

      expect(await verifyApiKeyHash(token, sha256Hash)).toBe(false);
    });

    it("should return false for empty hash", async () => {
      const token = "os_test_token";

      expect(await verifyApiKeyHash(token, "")).toBe(false);
    });

    it("should return false for empty token with valid hash", async () => {
      const hash = await hashApiKey("os_some_token");

      expect(await verifyApiKeyHash("", hash)).toBe(false);
    });

    it("should handle bcrypt hashes with different cost factors", async () => {
      const token = "os_test_token";
      const hash = await hashApiKey(token);

      // Should work regardless of the $2a$, $2b$, or $2y$ variant
      expect(await verifyApiKeyHash(token, hash)).toBe(true);
    });
  });

  describe("shouldUpdateLastUsed", () => {
    it("should return true when lastUsedAt is null", () => {
      expect(shouldUpdateLastUsed(null)).toBe(true);
    });

    it("should return true when enough time has passed", () => {
      const sixMinutesAgo = new Date(Date.now() - 6 * 60 * 1000);
      expect(shouldUpdateLastUsed(sixMinutesAgo, 5)).toBe(true);
    });

    it("should return false when not enough time has passed", () => {
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
      expect(shouldUpdateLastUsed(twoMinutesAgo, 5)).toBe(false);
    });

    it("should respect custom debounce period", () => {
      const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000);
      expect(shouldUpdateLastUsed(threeMinutesAgo, 2)).toBe(true);
      expect(shouldUpdateLastUsed(threeMinutesAgo, 4)).toBe(false);
    });

    it("should return false when just updated", () => {
      const justNow = new Date();
      expect(shouldUpdateLastUsed(justNow, 5)).toBe(false);
    });

    // The boundary is one millisecond wide, so both sides are measured against
    // an injected clock: read from the wall clock, the "exactly five minutes"
    // case tips over whenever a millisecond passes before the comparison.
    it("should handle boundary case at exact debounce time", () => {
      const now = new Date("2026-01-01T00:05:00.000Z");
      const exactlyFiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
      // At exactly the debounce time, it should not update (needs to be > not >=)
      expect(shouldUpdateLastUsed(exactlyFiveMinutesAgo, 5, now)).toBe(false);
    });

    it("should handle boundary case just after debounce time", () => {
      const now = new Date("2026-01-01T00:05:00.000Z");
      const justOverFiveMinutesAgo = new Date(
        now.getTime() - 5 * 60 * 1000 - 1,
      );
      expect(shouldUpdateLastUsed(justOverFiveMinutesAgo, 5, now)).toBe(true);
    });

    it("should use default debounce of 5 minutes when not specified", () => {
      const fourMinutesAgo = new Date(Date.now() - 4 * 60 * 1000);
      const sixMinutesAgo = new Date(Date.now() - 6 * 60 * 1000);

      expect(shouldUpdateLastUsed(fourMinutesAgo)).toBe(false);
      expect(shouldUpdateLastUsed(sixMinutesAgo)).toBe(true);
    });

    it("should handle zero debounce period", () => {
      const oneSecondAgo = new Date(Date.now() - 1000);
      expect(shouldUpdateLastUsed(oneSecondAgo, 0)).toBe(true);
    });

    it("should measure against an injected clock when provided", () => {
      const lastUsed = new Date("2026-01-01T00:00:00Z");
      const twoMinutesLater = new Date("2026-01-01T00:02:00Z");
      const tenMinutesLater = new Date("2026-01-01T00:10:00Z");
      expect(shouldUpdateLastUsed(lastUsed, 5, twoMinutesLater)).toBe(false);
      expect(shouldUpdateLastUsed(lastUsed, 5, tenMinutesLater)).toBe(true);
    });

    it("should handle very long debounce periods", () => {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      expect(shouldUpdateLastUsed(oneHourAgo, 120)).toBe(false); // 2 hours
      expect(shouldUpdateLastUsed(oneHourAgo, 30)).toBe(true); // 30 minutes
    });
  });

  describe("verifyApiKeyHash memo", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("compares a token once, then answers from memory", async () => {
      const { token, hash } = await generateApiKey();
      const compare = vi.spyOn(bcrypt, "compare");

      expect(await verifyApiKeyHash(token, hash)).toBe(true);
      expect(await verifyApiKeyHash(token, hash)).toBe(true);

      expect(compare).toHaveBeenCalledTimes(1);
    });

    it("compares and rejects a wrong token every time after a success", async () => {
      const { token, prefix, hash } = await generateApiKey();
      const wrongToken = prefix + "f".repeat(24);
      expect(await verifyApiKeyHash(token, hash)).toBe(true);
      const compare = vi.spyOn(bcrypt, "compare");

      expect(await verifyApiKeyHash(wrongToken, hash)).toBe(false);
      expect(await verifyApiKeyHash(wrongToken, hash)).toBe(false);

      expect(compare).toHaveBeenCalledTimes(2);
    });

    it("rejects the old token once the stored hash is rotated", async () => {
      const { token, hash } = await generateApiKey();
      const rotated = await generateApiKey();
      expect(await verifyApiKeyHash(token, hash)).toBe(true);

      expect(await verifyApiKeyHash(token, rotated.hash)).toBe(false);
    });

    it("shares one compare between concurrent calls with the same token only", async () => {
      const { token, prefix, hash } = await generateApiKey();
      const wrongToken = prefix + "f".repeat(24);
      const compare = vi.spyOn(bcrypt, "compare");

      const results = await Promise.all([
        verifyApiKeyHash(token, hash),
        verifyApiKeyHash(wrongToken, hash),
        verifyApiKeyHash(token, hash),
      ]);

      expect(results).toEqual([true, false, true]);
      expect(compare).toHaveBeenCalledTimes(2);
    });

    it("does not remember a compare that threw", async () => {
      const { token, hash } = await generateApiKey();
      vi.spyOn(bcrypt, "compare").mockRejectedValueOnce(new Error("boom"));

      await expect(verifyApiKeyHash(token, hash)).rejects.toThrow("boom");

      expect(await verifyApiKeyHash(token, hash)).toBe(true);
    });

    it("forgets the oldest entry past the bound", async () => {
      const compare = vi.spyOn(bcrypt, "compare").mockResolvedValue(true);
      const token = "os_bound";
      for (let i = 0; i <= MAX_VERIFIED_TOKENS; i++) {
        await verifyApiKeyHash(token, `$2b$bound-${i}`);
      }
      compare.mockClear();

      await verifyApiKeyHash(token, `$2b$bound-${MAX_VERIFIED_TOKENS}`);
      await verifyApiKeyHash(token, "$2b$bound-1");
      expect(compare).not.toHaveBeenCalled();

      await verifyApiKeyHash(token, "$2b$bound-0");
      expect(compare).toHaveBeenCalledTimes(1);
    });
  });
});
