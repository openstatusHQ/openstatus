const SUBSCRIBERS_ADDRESS = "notifications@subscribers.openstatus.dev";
const MAX_DISPLAY_NAME_LENGTH = 60;

/**
 * `From` header for status page emails. The page title is customer input, so
 * drop anything that would break the quoted display name (quotes, angle
 * brackets, backslashes, control chars) or make it look like an address (`@`),
 * and cap the length so it doesn't read as spam in the inbox.
 */
function displayName(pageTitle: string | null | undefined) {
  const cleaned = (pageTitle ?? "")
    .replace(/["<>\\@\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const name = Array.from(cleaned)
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .join("")
    .trim();
  return name || "openstatus";
}

export function statusPageFrom(pageTitle: string | null | undefined) {
  return `"${displayName(pageTitle)}" <${SUBSCRIBERS_ADDRESS}>`;
}

/**
 * Like `statusPageFrom`, but sends from the page's own domain once it has been
 * verified with Resend. Callers only pass `senderDomain` when it is verified.
 */
export function statusPageSender(
  pageTitle: string | null | undefined,
  senderDomain?: string | null,
) {
  if (!senderDomain) return statusPageFrom(pageTitle);
  return `"${displayName(pageTitle)}" <notifications@${senderDomain}>`;
}
