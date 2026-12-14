import { env } from "../env";
import { ATTRIBUTION_DOMAIN, type Attribution } from "./attribution";

// Custom events for the marketing site's Plausible. The names are the goals
// configured there, so renaming one orphans its goal.
export const PlausibleGoals = {
  Signup: "Signup",
  StartTrial: "Trial Start",
  Upgrade: "Upgrade",
} as const;

export type PlausibleGoal =
  (typeof PlausibleGoals)[keyof typeof PlausibleGoals];

const PLAUSIBLE_ENDPOINT = "https://plausible.io/api/event";
const PLAUSIBLE_DOMAIN = ATTRIBUTION_DOMAIN.slice(1);

export type PlausibleEvent = {
  goal: PlausibleGoal;
  // Page the event happened on; its host decides whether anything is sent.
  url: string;
  // The visitor's own headers. Plausible derives its visitor id from the IP
  // and user agent, which is what joins this event to the visit on the
  // marketing site, and it drops events from datacenter IPs.
  headers: Headers;
  attribution?: Attribution;
  props?: Record<string, string | undefined>;
};

function clientIp(headers: Headers) {
  return (
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    undefined
  );
}

/**
 * The request for Plausible's events API, or `undefined` when the event must
 * not be sent: off our own domain (self-hosted installs), or without the
 * visitor's IP and user agent.
 */
export function buildPlausibleRequest(event: PlausibleEvent) {
  let url: URL;
  try {
    url = new URL(event.url);
  } catch {
    return undefined;
  }
  if (
    url.hostname !== PLAUSIBLE_DOMAIN &&
    !url.hostname.endsWith(ATTRIBUTION_DOMAIN)
  ) {
    return undefined;
  }

  const ip = clientIp(event.headers);
  const userAgent = event.headers.get("user-agent");
  if (!ip || !userAgent) return undefined;

  const { landing_referrer, ...attribution } = event.attribution ?? {};
  // A visit that went idle starts a new Plausible session here; the campaign
  // params and referrer of the first touch keep its source right. `ref` stays
  // out of the URL: Plausible would read our CTA slot as the source.
  for (const [key, value] of Object.entries(attribution)) {
    if (key.startsWith("utm_") && value) url.searchParams.set(key, value);
  }

  const props: Record<string, string> = {};
  for (const [key, value] of Object.entries({
    ...attribution,
    landing_referrer,
    ...event.props,
  })) {
    if (value) props[key] = value;
  }

  return {
    headers: {
      "content-type": "application/json",
      "user-agent": userAgent,
      "x-forwarded-for": ip,
    },
    body: {
      domain: PLAUSIBLE_DOMAIN,
      name: event.goal,
      url: url.toString(),
      ...(landing_referrer ? { referrer: `https://${landing_referrer}` } : {}),
      props,
    },
  };
}

/** Best effort: never throws, and sends nothing outside production. */
export async function trackPlausibleGoal(event: PlausibleEvent) {
  if (env.NODE_ENV !== "production") return;
  const request = buildPlausibleRequest(event);
  if (!request) return;
  try {
    await fetch(PLAUSIBLE_ENDPOINT, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(3_000),
    });
  } catch (error) {
    console.error(`Failed to send Plausible goal ${event.goal}:`, error);
  }
}
