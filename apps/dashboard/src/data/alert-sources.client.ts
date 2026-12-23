import type { AlertEventStatus } from "@openstatus/db/src/schema/alerts/constants";
import type { AlertSourceVerify } from "@openstatus/db/src/schema/alerts/validation";

import type { StatusVariant } from "@/components/common/status/dot";

export const alertEventStatusConfig = {
  accepted: { label: "Accepted", variant: "info" },
  processed: { label: "Processed", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
  rejected: { label: "Rejected", variant: "warning" },
} as const satisfies Record<
  AlertEventStatus,
  { label: string; variant: StatusVariant }
>;

/** "2 opened, 1 resolved"; an em dash when nothing happened. */
export function alertEventResultSummary(
  result: {
    opened: number;
    updated: number;
    resolved: number;
    ignored: number;
  } | null,
): string {
  if (!result) return "—";
  const parts = (["opened", "updated", "resolved", "ignored"] as const)
    .filter((key) => result[key] > 0)
    .map((key) => `${result[key]} ${key}`);
  return parts.length > 0 ? parts.join(", ") : "—";
}

/** While the rotated-out URL still works; `null` once it stopped. */
export function previousTokenExpiry(
  secret: { previousTokenExpiresAt: Date | null } | undefined,
  now = new Date(),
): Date | null {
  const expiresAt = secret?.previousTokenExpiresAt;
  return expiresAt && expiresAt > now ? expiresAt : null;
}

/** The body as sent, indented when it is JSON. */
export function formatAlertBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export const SIGNING_SECRET_ENV = "OPENSTATUS_SIGNING_SECRET";

/**
 * A cURL command that sends `body` as JSON, the way the source verifies it. A
 * signing mode reads the secret from `$OPENSTATUS_SIGNING_SECRET`, so the
 * snippet never shows it.
 */
export function alertSourceCurl(args: {
  url: string;
  verify: AlertSourceVerify;
  headers: Record<string, string>;
  body: string;
}): string {
  const { url, verify, body } = args;
  const signatureHeader = verify.header?.toLowerCase();
  const headers = Object.entries({
    "content-type": "application/json",
    ...Object.fromEntries(
      Object.entries(args.headers).map(([name, value]) => [
        name.toLowerCase(),
        value,
      ]),
    ),
  }).filter(([name]) => name !== signatureHeader);
  const data = `  --data ${shellQuote(body)}`;
  const lines = [`curl -X POST ${shellQuote(url)}`];
  for (const [name, value] of headers) {
    lines.push(`  -H ${shellQuote(`${name}: ${value}`)}`);
  }
  const prefix = verify.prefix ?? "";

  if (verify.mode === "token" || !signatureHeader) {
    lines.push(data);
    return lines.join(" \\\n");
  }
  if (verify.mode === "header") {
    lines.push(`  -H "${signatureHeader}: ${prefix}$${SIGNING_SECRET_ENV}"`);
    lines.push(data);
    return lines.join(" \\\n");
  }

  // the signature covers the exact bytes sent, so both read one variable
  const digest =
    verify.encoding === "base64"
      ? `openssl dgst -sha256 -hmac "$${SIGNING_SECRET_ENV}" -binary | base64`
      : `openssl dgst -sha256 -hmac "$${SIGNING_SECRET_ENV}" -hex | sed 's/^.* //'`;
  const setup = [
    `BODY=${shellQuote(body)}`,
    `SIGNATURE=$(printf '%s' "$BODY" | ${digest})`,
  ];
  lines.push(`  -H "${signatureHeader}: ${prefix}$SIGNATURE"`);
  lines.push(`  --data "$BODY"`);
  return `${setup.join("\n")}\n${lines.join(" \\\n")}`;
}
