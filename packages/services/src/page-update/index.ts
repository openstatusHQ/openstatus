// The delivery side of subscriber notifications, for the outbox handlers in
// apps/workflows. The enqueue side lives in `./enqueue` and is called by the
// status report and maintenance mutations.

export { forgetCascadedPageUpdates } from "./enqueue";
export { fanOutPageUpdate, type FanOutResult } from "./fanout";
export {
  type DeliveryPage,
  type DeliveryRowRef,
  type PageUpdateDeliveries,
  type ResolvedDelivery,
  loadPageUpdateDeliveries,
  resolvePageUpdateDelivery,
} from "./load";
export * from "./kinds";

// The single-attempt senders the handlers deliver through. Re-exported so
// workflows reaches them through services, which already depends on them.
export {
  WebhookSendError,
  deliverSlackPageUpdate,
  isRetryableWebhookError,
  pageUpdateEmailFingerprint,
  sendEmailBatchDelivery,
  sendWebhookDelivery,
} from "@openstatus/subscriptions";
export type {
  PageUpdate,
  PageUpdateBatchResult,
  SlackDeliveryResult,
  Subscription,
} from "@openstatus/subscriptions";
