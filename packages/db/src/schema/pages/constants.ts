export const subdomainSafeList = [
  "api",
  "app",
  "www",
  "docs",
  "checker",
  "time",
  "help",
  "data-table",
  "light",
  "workflows",
  "template",
  "ssh",
  "themes",
  "shop",
  "skills",
  "cli",
  "mail",
  "notifications",
  "ship",
  "subscribers",
  "events",
];

export const pageAccessTypes = [
  "public",
  "password",
  "email-domain",
  "ip-restriction",
] as const;

// card values of monitor checks; "manual" belongs to status reports only
export const pageCheckCardValues = ["duration", "requests", "runs"] as const;
export const pageCardValues = [...pageCheckCardValues, "manual"] as const;

// written on create; stays "requests" until pages have moved to "runs"
export const NEW_PAGE_CONFIGURATION_VALUE = "requests" as const;

export const subscriptionChannels = [
  "email",
  "slack-feed",
  "rss",
  "json",
] as const;
export type SubscriptionChannel = (typeof subscriptionChannels)[number];

/**
 * The channels a visitor can actually use under each access type. A page keeps
 * its stored selection; a channel missing here is simply not offered.
 */
export const reachableSubscriptionChannels: Record<
  (typeof pageAccessTypes)[number],
  readonly SubscriptionChannel[]
> = {
  public: subscriptionChannels,
  // Feed urls carry the password.
  password: subscriptionChannels,
  // A feed reader cannot sign in as a visitor.
  "email-domain": ["email"],
  // Slack fetches the feed from its own servers, outside any allowed range.
  // Other readers work when they run inside one.
  "ip-restriction": ["email", "rss", "json"],
};
