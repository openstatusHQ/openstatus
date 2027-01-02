export { default as FeedbackEmail } from "../emails/feedback";
export { default as FollowUpEmail } from "../emails/followup";
export { default as SlackFeedbackEmail } from "../emails/slack-feedback";
export { default as PageSubscriptionEmail } from "../emails/page-subscription";
export { default as TeamInviteReminderEmail } from "../emails/team-invite-reminder";
export { default as WelcomeEmail } from "../emails/welcome";
export { default as TeamInvitationEmail } from "../emails/team-invitation";
export { default as MonitorPausedEmail } from "../emails/monitor-paused";
export { default as MonitorDeactivationEmail } from "../emails/monitor-deactivation";
export { default as PrivateLocationAlertEmail } from "../emails/private-location-alert";
export {
  default as EscalationAlertEmail,
  escalationAlertSubject,
} from "../emails/escalation-alert";
export type { EscalationAlertProps } from "../emails/escalation-alert";
export { default as WebhookEndpointDisabledEmail } from "../emails/webhook-endpoint-disabled";
export { default as StatusPageMagicLinkEmail } from "../emails/status-page-magic-link";
export { default as DashboardMagicLinkEmail } from "../emails/dashboard-magic-link";

export { monitorDeactivationEmail, monitorPausedEmail } from "./render";
export { statusPageFrom } from "./sender";
export {
  cancelScheduledEmail,
  sendEmail,
  sendEmailHtml,
  sendBatchEmailHtml,
} from "./send";
export {
  billingRecipients,
  schedulePlanEndingSoon,
  sendCancellationScheduled,
  sendMemberAccessEnding,
  sendMemberRemoved,
  sendOwnershipTransferred,
  sendPlanDowngraded,
  sendPlanRestored,
  sendPlanTrimmed,
  sendTrialEnding,
  stripeIdempotencyKey,
} from "./billing";

export { sendIncidentCommander } from "./incident";

export { EmailClient } from "./client";
export type { PageUpdateBatchResult } from "./client";
export type { EmailProvider } from "./provider-types";
