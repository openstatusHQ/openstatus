import {
  type pageAccessTypes,
  type SubscriptionChannel,
  subscriptionChannels,
} from "@openstatus/db/src/schema/pages/constants";

type PageAccessType = (typeof pageAccessTypes)[number];

export type StatusUpdateType = SubscriptionChannel;

export function getStatusUpdateTypes(args: {
  accessType: PageAccessType;
  emailSubscriptionsEnabled: boolean;
  subscriptionChannels: readonly SubscriptionChannel[];
}): StatusUpdateType[] {
  const offered: readonly StatusUpdateType[] =
    // Feeds cannot authenticate visitors to email-domain pages.
    args.accessType === "email-domain" ? ["email"] : subscriptionChannels;

  return offered.filter(
    (type) =>
      args.subscriptionChannels.includes(type) &&
      (type !== "email" || args.emailSubscriptionsEnabled),
  );
}
