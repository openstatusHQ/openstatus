import type { NotificationProvider } from "@openstatus/db/src/schema";
import type { EscalationNotificationContext } from "@openstatus/notification-base";
import { sendEscalation as sendWhatsappEscalation } from "@openstatus/notification-bird-whatsapp";
import { sendEscalation as sendDiscordEscalation } from "@openstatus/notification-discord";
import { sendEscalation as sendEmailEscalation } from "@openstatus/notification-emails";
import { sendEscalation as sendGoogleChatEscalation } from "@openstatus/notification-google-chat";
import { sendEscalation as sendGrafanaOncallEscalation } from "@openstatus/notification-grafana-oncall";
import { sendEscalation as sendMsTeamsEscalation } from "@openstatus/notification-ms-teams";
import { sendEscalation as sendNtfyEscalation } from "@openstatus/notification-ntfy";
import { sendEscalation as sendOpsGenieEscalation } from "@openstatus/notification-opsgenie";
import { sendEscalation as sendPagerdutyEscalation } from "@openstatus/notification-pagerduty";
import { sendEscalation as sendSlackEscalation } from "@openstatus/notification-slack";
import { sendEscalation as sendTelegramEscalation } from "@openstatus/notification-telegram";
import { sendEscalation as sendSmsEscalation } from "@openstatus/notification-twillio-sms";
import { sendEscalation as sendWebhookEscalation } from "@openstatus/notification-webhook";

export const escalationProviderToFunction: Record<
  NotificationProvider,
  (ctx: EscalationNotificationContext) => Promise<void>
> = {
  discord: sendDiscordEscalation,
  email: sendEmailEscalation,
  "google-chat": sendGoogleChatEscalation,
  "grafana-oncall": sendGrafanaOncallEscalation,
  "ms-teams": sendMsTeamsEscalation,
  ntfy: sendNtfyEscalation,
  opsgenie: sendOpsGenieEscalation,
  pagerduty: sendPagerdutyEscalation,
  slack: sendSlackEscalation,
  sms: sendSmsEscalation,
  telegram: sendTelegramEscalation,
  webhook: sendWebhookEscalation,
  whatsapp: sendWhatsappEscalation,
};
