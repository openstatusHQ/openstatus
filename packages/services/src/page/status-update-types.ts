import {
  type pageAccessTypes,
  reachableSubscriptionChannels,
  type SubscriptionChannel,
} from "@openstatus/db/src/schema/pages/constants";

type PageAccessType = (typeof pageAccessTypes)[number];

export type StatusUpdateType = SubscriptionChannel;

export function getStatusUpdateTypes(args: {
  accessType: PageAccessType;
  emailSubscriptionsEnabled: boolean;
  subscriptionChannels: readonly SubscriptionChannel[];
}): StatusUpdateType[] {
  return reachableSubscriptionChannels[args.accessType].filter(
    (type) =>
      args.subscriptionChannels.includes(type) &&
      (type !== "email" || args.emailSubscriptionsEnabled),
  );
}
