const SUBSCRIBERS_ADDRESS = "notifications@subscribers.openstatus.dev";
const MAX_DISPLAY_NAME_LENGTH = 60;

function addressOf(sender: string | undefined): string {
  if (!sender) return SUBSCRIBERS_ADDRESS;
  const match = sender.match(/<([^<>]+)>/);
  return (match?.[1] ?? sender).trim() || SUBSCRIBERS_ADDRESS;
}

/**
 * `From` header for status page emails. The page title is customer input, so
 * drop anything that would break the quoted display name (quotes, angle
 * brackets, backslashes, control chars) or make it look like an address (`@`),
 * and cap the length so it doesn't read as spam in the inbox.
 */
export function statusPageFrom(
  pageTitle: string | null | undefined,
  sender?: string,
) {
  const cleaned = (pageTitle ?? "")
    .replace(/["<>\\@\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const name = Array.from(cleaned)
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .join("")
    .trim();
  return `"${name || "openstatus"}" <${addressOf(sender)}>`;
}
