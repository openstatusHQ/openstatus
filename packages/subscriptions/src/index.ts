// Export channel functions
export {
  pageUpdateEmailFingerprint,
  sendEmailBatchDelivery,
  sendEmailNotifications,
  sendEmailVerification,
  validateEmailConfig,
} from "./channels/email";
export {
  buildTestPayload,
  buildWebhookRequest,
  detectWebhookFlavor,
  sendTestWebhookRequest,
  sendWebhookDelivery,
  sendWebhookNotifications,
  sendWebhookVerification,
  validateWebhookConfig,
} from "./channels/webhook";
export type { WebhookFlavor } from "./channels/webhook";
export {
  isRetryableWebhookError,
  postWebhookOnce,
  WebhookSendError,
} from "./channels/retry";
export {
  createSlackChannel,
  deliverSlackPageUpdate,
  sendSlackNotifications,
  validateSlackConfig,
} from "./channels/slack";
export type {
  SlackChannelDeps,
  SlackClient,
  SlackDeliveryResult,
} from "./channels/slack";
export { buildReplyMessage, buildRootMessage } from "./channels/slack-blocks";
export {
  createMemoryAnchorStore,
  createRedisAnchorStore,
} from "./channels/slack-store";
export type { SlackAnchorStore } from "./channels/slack-store";
export { getChannel } from "./channels/index";

export {
  buildMaintenancePageUpdate,
  buildStatusReportPageUpdate,
  maintenanceUpdateWith,
  statusReportUpdateWith,
} from "./page-update";
export type {
  MaintenanceUpdateWithRelations,
  StatusReportUpdateWithRelations,
} from "./page-update";

// Export dispatcher functions
export {
  dispatchStatusReportUpdate,
  dispatchMaintenanceUpdate,
  dispatchPageUpdate,
} from "./dispatcher";

// Subscription CRUD lives in `@openstatus/services/page-subscriber` —
// this package now only ships the channel + dispatcher primitives that
// the service layer composes on top of.

// Export types
export type { PageUpdateBatchResult } from "@openstatus/emails";
export type { Subscription, PageUpdate, SubscriptionChannel } from "./types";
