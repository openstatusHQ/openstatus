import { TIMESTAMP_TOLERANCE_SECONDS, WEBHOOK_USER_AGENT } from "./constants";
import { fromBase64, secretKey, toBase64 } from "./secret";

const encoder = new TextEncoder();

export type SignedContent = {
  /** `webhook-id`: the delivery's id. */
  id: string;
  /** `webhook-timestamp`, unix seconds, as sent. */
  timestamp: number | string;
  /** The raw body, exactly as sent. */
  body: string;
};

async function hmac(
  key: Uint8Array<ArrayBuffer>,
  content: SignedContent,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      encoder.encode(`${content.id}.${content.timestamp}.${content.body}`),
    ),
  );
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/**
 * The `webhook-signature` value: one `v1,<base64>` per secret, space
 * separated, in the order given.
 */
export async function sign(
  content: SignedContent,
  secrets: string | readonly string[],
): Promise<string> {
  const list = typeof secrets === "string" ? [secrets] : secrets;
  if (list.length === 0) throw new Error("sign needs at least one secret");
  const signatures = await Promise.all(
    list.map(
      async (secret) => `v1,${toBase64(await hmac(toKey(secret), content))}`,
    ),
  );
  return signatures.join(" ");
}

function toKey(secret: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(secretKey(secret));
}

/** The headers of one delivery attempt; the timestamp is the attempt's. */
export async function buildHeaders(args: {
  deliveryId: number;
  body: string;
  secrets: readonly string[];
  now?: Date;
}): Promise<Record<string, string>> {
  const id = String(args.deliveryId);
  const timestamp = Math.floor((args.now ?? new Date()).getTime() / 1000);
  return {
    "content-type": "application/json",
    "user-agent": WEBHOOK_USER_AGENT,
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": await sign(
      { id, timestamp, body: args.body },
      args.secrets,
    ),
  };
}

type HeaderSource =
  | Headers
  | Record<string, string | readonly string[] | undefined>;

function header(headers: HeaderSource, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    return typeof value === "string" ? value : value?.[0];
  }
  return undefined;
}

/**
 * Whether a request was signed with `secret` and sent within the tolerance:
 * what a receiver runs on the raw body before parsing it. Any one valid
 * signature in the header is enough, which is what makes rotation seamless.
 */
export async function verify(args: {
  body: string;
  headers: HeaderSource;
  secret: string;
  now?: Date;
  toleranceSeconds?: number;
}): Promise<boolean> {
  const id = header(args.headers, "webhook-id");
  const timestampHeader = header(args.headers, "webhook-timestamp");
  const signatureHeader = header(args.headers, "webhook-signature");
  if (!id || !timestampHeader || !signatureHeader) return false;
  if (!/^\d+$/.test(timestampHeader)) return false;

  const timestamp = Number(timestampHeader);
  const nowSeconds = Math.floor((args.now ?? new Date()).getTime() / 1000);
  const tolerance = args.toleranceSeconds ?? TIMESTAMP_TOLERANCE_SECONDS;
  if (!(Math.abs(nowSeconds - timestamp) <= tolerance)) return false;

  let expected: Uint8Array;
  try {
    expected = await hmac(toKey(args.secret), {
      id,
      timestamp: timestampHeader,
      body: args.body,
    });
  } catch {
    return false;
  }

  let valid = false;
  for (const entry of signatureHeader.split(" ")) {
    const [version, signature] = entry.split(",", 2);
    if (version !== "v1" || !signature) continue;
    let actual: Uint8Array;
    try {
      actual = fromBase64(signature);
    } catch {
      continue;
    }
    if (timingSafeEqual(expected, actual)) valid = true;
  }
  return valid;
}
