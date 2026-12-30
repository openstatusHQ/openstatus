import type { AlertSourceVerify } from "@openstatus/db/src/schema/alerts/native";

export type VerifyResult = { ok: true } | { ok: false; reason: string };

const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(value)),
  );
}

async function hmacSha256(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(value)),
  );
}

// Hashing both sides first keeps the comparison constant-time across lengths.
async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [digestA, digestB] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < digestA.length; i++) {
    diff |= (digestA[i] ?? 0) ^ (digestB[i] ?? 0);
  }
  return diff === 0;
}

function encode(bytes: Uint8Array, encoding: "hex" | "base64"): string {
  if (encoding === "base64") return btoa(String.fromCharCode(...bytes));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function stripPrefix(value: string, prefix: string | undefined) {
  if (!prefix) return value;
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}

export async function verifyRequest(args: {
  verify: AlertSourceVerify;
  signingSecret: string | null;
  headers: Record<string, string>;
  rawBody: string;
}): Promise<VerifyResult> {
  const { verify, signingSecret, headers, rawBody } = args;
  if (verify.mode === "token") return { ok: true };

  if (!signingSecret || !verify.header) {
    return { ok: false, reason: "Verification is not configured." };
  }
  const headerName = verify.header.toLowerCase();
  const raw = headers[headerName];
  if (raw === undefined) {
    return { ok: false, reason: `Missing ${headerName} header.` };
  }
  const value = stripPrefix(raw, verify.prefix);
  if (value === null) {
    return { ok: false, reason: `${headerName} header has the wrong prefix.` };
  }

  if (verify.mode === "header") {
    return (await constantTimeEqual(value, signingSecret))
      ? { ok: true }
      : { ok: false, reason: `${headerName} header does not match.` };
  }

  const encoding = verify.encoding ?? "hex";
  const expected = encode(await hmacSha256(signingSecret, rawBody), encoding);
  const received = encoding === "hex" ? value.toLowerCase() : value;
  return (await constantTimeEqual(expected, received))
    ? { ok: true }
    : { ok: false, reason: "Signature does not match." };
}
