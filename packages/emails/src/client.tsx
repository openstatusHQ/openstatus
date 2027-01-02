/** @jsxRuntime automatic @jsxImportSource react */

import { statusLabel } from "@openstatus/utils";
import { type Duration, Effect, Schedule } from "effect";
import { render } from "react-email";
import type {
  CreateBatchOptions,
  CreateBatchRequestOptions,
  CreateEmailOptions,
  CreateEmailRequestOptions,
} from "resend";

import DashboardMagicLinkEmail from "../emails/dashboard-magic-link";
import type { DashboardMagicLinkProps } from "../emails/dashboard-magic-link";
import EscalationAlertEmail, {
  type EscalationAlertProps,
  escalationAlertSubject,
} from "../emails/escalation-alert";
import FollowUpEmail from "../emails/followup";
import MonitorAlertEmail, {
  monitorAlertSubject,
} from "../emails/monitor-alert";
import type { MonitorAlertProps } from "../emails/monitor-alert";
import PageSubscriptionEmail from "../emails/page-subscription";
import type { PageSubscriptionProps } from "../emails/page-subscription";
import PageUpdateEmail from "../emails/page-update";
import type { PageUpdateProps } from "../emails/page-update";
import PrivateLocationAlertEmail, {
  privateLocationAlertSubject,
} from "../emails/private-location-alert";
import type { PrivateLocationAlertProps } from "../emails/private-location-alert";
import SlackFeedbackEmail from "../emails/slack-feedback";
import StatusPageMagicLinkEmail from "../emails/status-page-magic-link";
import type { StatusPageMagicLinkProps } from "../emails/status-page-magic-link";
import TeamInvitationEmail from "../emails/team-invitation";
import type { TeamInvitationProps } from "../emails/team-invitation";
import WebhookEndpointDisabledEmail, {
  webhookEndpointDisabledSubject,
} from "../emails/webhook-endpoint-disabled";
import type { WebhookEndpointDisabledProps } from "../emails/webhook-endpoint-disabled";
import { env } from "./env";
import {
  type EmailProvider,
  type EmailTransport,
  createEmailTransport,
} from "./provider";
import type { EmailBatchResult, EmailSendResult } from "./provider-types";
import { statusPageFrom } from "./sender";

export function pageUpdateSubject(req: {
  status: PageUpdateProps["status"];
  reportTitle: string;
}): string {
  if (req.status === "resolved") return `RESOLVED: ${req.reportTitle}`;
  if (req.status === "maintenance")
    return `${statusLabel("maintenance")}: ${req.reportTitle}`;
  return req.reportTitle;
}

const SYSTEM_FROM =
  env.EMAIL_FROM ?? "openstatus <notifications@notifications.openstatus.dev>";
const ACCOUNT_FROM =
  env.EMAIL_FROM ?? "openstatus <notifications@mail.openstatus.dev>";
const SUPPORT_EMAIL = "ping@openstatus.dev";

function pageFrom(pageTitle: string) {
  return statusPageFrom(pageTitle, env.EMAIL_FROM);
}

// Deterministic rejections: retrying the identical request can never succeed
// (e.g. 409 invalid_idempotent_request when a key is reused with a different
// body), it only burns the backoff and re-logs the error.
const NON_RETRYABLE_EMAIL_ERRORS = new Set<string>([
  "invalid_idempotent_request",
  "invalid_idempotency_key",
  "validation_error",
  "invalid_api_key",
  "invalid_access",
  "missing_api_key",
  "restricted_api_key",
]);

function isRetryableSendError(error: {
  name: string;
  statusCode?: number | null;
}): boolean {
  if (NON_RETRYABLE_EMAIL_ERRORS.has(error.name)) return false;
  if (
    error.statusCode !== undefined &&
    error.statusCode !== null &&
    error.statusCode >= 400 &&
    error.statusCode < 500 &&
    error.statusCode !== 408 &&
    error.statusCode !== 429
  ) {
    return false;
  }
  return true;
}

/** Outcome of `sendPageUpdateBatch`; `code` is the provider error name or a local code (`too_many_recipients`, `request_failed`). */
export type PageUpdateBatchResult =
  | { ok: true }
  | { ok: false; code: string; retryable: boolean };

// split an array into chunks of a given size.
function chunk<T>(array: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size));
  }
  return result;
}

export class EmailClient {
  public readonly client: EmailTransport;
  public readonly provider: EmailProvider;
  // Base delay for the per-batch send retry. Overridable so tests can run the
  // retry path without the real ~1s exponential sleep.
  private readonly retryBackoff: Duration.Input;

  constructor(
    opts: {
      apiKey?: string;
      provider?: EmailProvider;
      retryBackoff?: Duration.Input;
    } = {},
  ) {
    const resolved = createEmailTransport({
      apiKey: opts.apiKey,
      provider: opts.provider,
    });
    this.client = resolved.client;
    this.provider = resolved.provider;
    this.retryBackoff = opts.retryBackoff ?? "1000 millis";
  }

  private async sendEmail(
    payload: CreateEmailOptions,
    requestOptions?: CreateEmailRequestOptions,
  ): Promise<EmailSendResult> {
    return this.client.emails.send(payload, requestOptions);
  }

  private async sendBatch(
    payloads: CreateBatchOptions,
    requestOptions?: CreateBatchRequestOptions,
  ): Promise<EmailBatchResult> {
    return this.client.batch.send(payloads, requestOptions);
  }

  public async sendFollowUp(req: { to: string }) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending follow up email to ${req.to}`);
      return;
    }

    try {
      const html = await render(<FollowUpEmail />);
      const result = await this.sendEmail({
        from: "Thibault Le Ouay Ducasse <welcome@openstatus.dev>",
        replyTo: "Thibault Le Ouay Ducasse <thibault@openstatus.dev>",
        subject: "How's it going with openstatus?",
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent follow up email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending follow up email to ${req.to}: ${err}`);
    }
  }

  public async sendFollowUpBatched(req: { to: string[] }) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending follow up emails to ${req.to.join(", ")}`);
      return;
    }

    const html = await render(<FollowUpEmail />);
    const result = await this.sendBatch(
      req.to.map((subscriber) => ({
        from: "Thibault Le Ouay Ducasse <thibault@openstatus.dev>",
        subject: "How's it going with openstatus?",
        to: subscriber,
        html,
      })),
    );

    if (result.error) {
      //  We only throw the error if we are rate limited
      if (result.error?.name === "rate_limit_exceeded") {
        throw result.error;
      }
      //  Otherwise let's log the error and continue
      console.error(
        `Error sending follow up email to ${req.to}: ${result.error}`,
      );
      return;
    }

    console.log(`Sent follow up emails to ${req.to}`);
  }

  public async sendSlackFeedback(req: { to: string }) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending slack feedback email to ${req.to}`);
      return;
    }

    try {
      const html = await render(<SlackFeedbackEmail />);
      const result = await this.sendEmail({
        from: "Thibault Le Ouay Ducasse <thibault@openstatus.dev>",
        replyTo: "Thibault Le Ouay Ducasse <thibault@openstatus.dev>",
        subject: "How's the Slack app working for you?",
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent slack feedback email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending slack feedback email to ${req.to}: ${err}`);
    }
  }

  public async sendSlackFeedbackBatched(req: { to: string[] }) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending slack feedback emails to ${req.to.join(", ")}`);
      return;
    }

    const html = await render(<SlackFeedbackEmail />);
    const result = await this.sendBatch(
      req.to.map((subscriber) => ({
        from: "Thibault Le Ouay Ducasse <thibault@openstatus.dev>",
        subject: "How's the Slack app working for you?",
        to: subscriber,
        html,
      })),
    );

    if (result.error) {
      if (result.error?.name === "rate_limit_exceeded") {
        throw result.error;
      }
      console.error(
        `Error sending slack feedback email to ${req.to}: ${result.error}`,
      );
      return;
    }

    console.log(`Sent slack feedback emails to ${req.to}`);
  }

  public async sendPageUpdate(
    req: Omit<
      PageUpdateProps,
      "unsubscribeUrl" | "manageUrl" | "statusPageUrl"
    > & {
      subscribers: Array<{ email: string; token: string }>;
      pageSlug: string;
      customDomain?: string | null;
      // Base key for Resend idempotency. The per-batch retry below would
      // otherwise re-send the whole chunk if a request succeeds server-side
      // but the response is lost. Must be stable across retries.
      idempotencyKey?: string;
    },
  ) {
    const statusPageBaseUrl = req.customDomain
      ? `https://${req.customDomain}`
      : `https://${req.pageSlug}.openstatus.dev`;

    if (env.NODE_ENV === "development") {
      console.log(
        `Sending page update emails to ${req.subscribers
          .map((s) => s.email)
          .join(", ")}`,
      );
      return;
    }

    const chunks = chunk(req.subscribers, 100);
    for (let i = 0; i < chunks.length; i++) {
      const recipients = chunks[i];
      // suffix the chunk index so a multi-batch send doesn't collide its
      // own chunks on a single shared key
      const batchKey = req.idempotencyKey
        ? `${req.idempotencyKey}:${i}`
        : undefined;
      const sendEmail = Effect.tryPromise({
        try: () =>
          this.sendBatch(
            recipients.map((subscriber) => {
              const unsubscribeUrl = `${statusPageBaseUrl}/unsubscribe/${subscriber.token}`;
              const manageUrl = `${statusPageBaseUrl}/manage/${subscriber.token}`;
              return {
                from: pageFrom(req.pageTitle),
                subject: pageUpdateSubject(req),
                to: subscriber.email,
                react: (
                  <PageUpdateEmail
                    {...req}
                    statusPageUrl={statusPageBaseUrl}
                    unsubscribeUrl={unsubscribeUrl}
                    manageUrl={manageUrl}
                  />
                ),
              };
            }),
            batchKey ? { idempotencyKey: batchKey } : undefined,
          ),
        catch: (_unknown) =>
          new Error(
            `Error sending page update batch to ${recipients.map(
              (r) => r.email,
            )}`,
          ),
      }).pipe(
        Effect.andThen((result) =>
          result.error ? Effect.fail(result.error) : Effect.succeed(result),
        ),
        Effect.retry({
          times: 3,
          schedule: Schedule.exponential(this.retryBackoff),
          while: isRetryableSendError,
        }),
      );
      await Effect.runPromise(sendEmail).catch(console.error);
    }

    console.log(
      `Sent page update email to ${req.subscribers.length} subscribers`,
    );
  }

  /**
   * No chunking (the claim is the chunk) and no in-process retry (the outbox row
   * is the retry). Never throws; `code` never quotes a recipient.
   */
  public async sendPageUpdateBatch(
    req: Omit<
      PageUpdateProps,
      "unsubscribeUrl" | "manageUrl" | "statusPageUrl"
    > & {
      subscribers: Array<{ email: string; token: string }>;
      pageSlug: string;
      customDomain?: string | null;
      /** Must be stable across retries of the same recipients. */
      idempotencyKey: string;
      /** Aborts the request; it then reads as a retryable failure. */
      signal?: AbortSignal;
    },
  ): Promise<PageUpdateBatchResult> {
    if (req.subscribers.length === 0) return { ok: true };
    if (req.subscribers.length > 100) {
      return {
        ok: false,
        code: "too_many_recipients",
        retryable: false,
      };
    }

    if (env.NODE_ENV === "development") {
      console.log(
        `Sending page update emails to ${req.subscribers.length} subscribers`,
      );
      return { ok: true };
    }

    const statusPageBaseUrl = req.customDomain
      ? `https://${req.customDomain}`
      : `https://${req.pageSlug}.openstatus.dev`;
    const { subscribers, idempotencyKey, signal, ...props } = req;

    try {
      const result = await this.sendBatch(
        subscribers.map((subscriber) => ({
          from: pageFrom(req.pageTitle),
          subject: pageUpdateSubject(req),
          to: subscriber.email,
          react: (
            <PageUpdateEmail
              {...props}
              statusPageUrl={statusPageBaseUrl}
              unsubscribeUrl={`${statusPageBaseUrl}/unsubscribe/${subscriber.token}`}
              manageUrl={`${statusPageBaseUrl}/manage/${subscriber.token}`}
            />
          ),
        })),
        { idempotencyKey, signal },
      );
      if (result.error) {
        return {
          ok: false,
          code: result.error.name,
          retryable: isRetryableSendError(result.error),
        };
      }
      return { ok: true };
    } catch {
      // A network failure or an SDK throw; the request may not have arrived.
      return { ok: false, code: "request_failed", retryable: true };
    }
  }

  public async sendTeamInvitation(req: TeamInvitationProps & { to: string }) {
    if (env.NODE_ENV === "development") {
      const inviteUrl = `${req.baseUrl ?? "http://localhost:3000/invite"}?token=${req.token}`;
      console.log(`Sending team invitation email to ${req.to}`);
      console.log(`>>> Team Invitation Link: ${inviteUrl}`);
      return;
    }

    try {
      const html = await render(<TeamInvitationEmail {...req} />);
      const result = await this.sendEmail({
        from: ACCOUNT_FROM,
        replyTo: SUPPORT_EMAIL,
        subject: req.workspaceName
          ? `${req.invitedBy} invited you to join ${req.workspaceName} on openstatus`
          : `${req.invitedBy} invited you to join openstatus`,
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent team invitation email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending team invitation email to ${req.to}`, err);
    }
  }

  public async sendMonitorAlert(req: MonitorAlertProps & { to: string }) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending monitor alert email to ${req.to}`);
      return;
    }

    try {
      const { to: _to, ...props } = req;
      const html = await render(<MonitorAlertEmail {...props} />);
      const result = await this.sendEmail({
        from: SYSTEM_FROM,
        replyTo: SUPPORT_EMAIL,
        subject: monitorAlertSubject(props),
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent monitor alert email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending monitor alert to ${req.to}`, err);
      throw err;
    }
  }

  public async sendPageSubscription(
    req: PageSubscriptionProps & { to: string },
  ) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending page subscription email to ${req.to}`);
      return;
    }

    try {
      const html = await render(<PageSubscriptionEmail {...req} />);
      const result = await this.sendEmail({
        from: pageFrom(req.page),
        subject: `Confirm your subscription to ${req.page}`,
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent page subscription email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending page subscription to ${req.to}`, err);
    }
  }

  public async sendStatusPageMagicLink(
    req: StatusPageMagicLinkProps & { to: string },
  ) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending status page magic link email to ${req.to}`);
      console.log(`>>> Magic Link: ${req.link}`);
      return;
    }

    try {
      const html = await render(<StatusPageMagicLinkEmail {...req} />);
      const result = await this.sendEmail({
        from: pageFrom(req.page),
        subject: `Authenticate to ${req.page}`,
        to: req.to,
        html,
      });

      if (!result.error) {
        console.log(`Sent status page magic link email to ${req.to}`);
        return;
      }

      throw result.error;
    } catch (err) {
      console.error(`Error sending status page magic link to ${req.to}`, err);
    }
  }

  /** Throws on a Resend failure so the login form can say the email did not go out. */
  public async sendDashboardMagicLink(
    req: DashboardMagicLinkProps & { to: string },
  ) {
    if (env.NODE_ENV === "development") {
      console.log(`Sending dashboard magic link email to ${req.to}`);
      console.log(`>>> Magic Link: ${req.link}`);
      return;
    }

    const html = await render(<DashboardMagicLinkEmail link={req.link} />);
    const result = await this.sendEmail({
      from: ACCOUNT_FROM,
      subject: "Sign in to openstatus",
      to: req.to,
      html,
    });

    if (result.error) {
      console.error(
        `Error sending dashboard magic link to ${req.to}`,
        result.error,
      );
      throw result.error;
    }
    console.log(`Sent dashboard magic link email to ${req.to}`);
  }

  public async sendPrivateLocationAlert(
    req: Omit<PrivateLocationAlertProps, "lastSeenAt"> & {
      to: string[];
      lastSeenAt: Date;
    },
  ) {
    if (req.to.length === 0) return;

    const subject = privateLocationAlertSubject(req);

    if (env.NODE_ENV === "development") {
      console.log(
        `Sending private location ${req.status} email to ${req.to.join(", ")}`,
      );
      return;
    }

    try {
      const html = await render(
        <PrivateLocationAlertEmail
          locationName={req.locationName}
          status={req.status}
          lastSeenAt={req.lastSeenAt.toISOString()}
          monitorCount={req.monitorCount}
        />,
      );
      for (const recipients of chunk(req.to, 100)) {
        const result = await this.sendBatch(
          recipients.map((to) => ({
            from: SYSTEM_FROM,
            replyTo: SUPPORT_EMAIL,
            subject,
            to,
            html,
          })),
        );

        if (result.error) {
          if (result.error?.name === "rate_limit_exceeded") {
            throw result.error;
          }
          console.error(
            `Error sending private location alert to ${req.to}: ${result.error}`,
          );
          return;
        }
      }

      console.log(`Sent private location ${req.status} email to ${req.to}`);
    } catch (err) {
      console.error(
        `Error sending private location alert to ${req.to}: ${err}`,
      );
    }
  }

  /** Throws on any failure: the caller decides whether a missed notice matters. */
  public async sendWebhookEndpointDisabled(
    req: Omit<WebhookEndpointDisabledProps, "disabledAt"> & {
      to: string[];
      disabledAt: Date;
    },
  ) {
    if (req.to.length === 0) return;

    const subject = webhookEndpointDisabledSubject(req);

    if (env.NODE_ENV === "development") {
      console.log(
        `Sending webhook endpoint disabled email to ${req.to.join(", ")}`,
      );
      return;
    }

    const html = await render(
      <WebhookEndpointDisabledEmail
        endpointHost={req.endpointHost}
        description={req.description}
        reason={req.reason}
        disabledAt={req.disabledAt.toISOString()}
      />,
    );
    for (const recipients of chunk(req.to, 100)) {
      const result = await this.sendBatch(
        recipients.map((to) => ({
          from: SYSTEM_FROM,
          replyTo: SUPPORT_EMAIL,
          subject,
          to,
          html,
        })),
      );
      if (result.error) throw result.error;
    }

    console.log(`Sent webhook endpoint disabled email to ${req.to}`);
  }

  /** Throws on any failure so the escalation delivery outbox retries or dead-letters. */
  public async sendEscalationAlert(req: EscalationAlertProps & { to: string }) {
    const { to, ...props } = req;
    const subject = escalationAlertSubject(props);

    if (env.NODE_ENV === "development") {
      console.log(`Sending escalation alert email to ${to}: ${subject}`);
      return;
    }

    const html = await render(<EscalationAlertEmail {...props} />);

    const result = await this.sendEmail({
      from: SYSTEM_FROM,
      replyTo: SUPPORT_EMAIL,
      subject,
      to,
      html,
    });
    if (result.error) {
      const statusCode =
        "statusCode" in result.error &&
        typeof result.error.statusCode === "number"
          ? result.error.statusCode
          : undefined;
      const err = new Error(
        statusCode !== undefined
          ? `Failed to send escalation email: HTTP ${statusCode} ${result.error.message}`
          : `Failed to send escalation email: ${result.error.message}`,
      ) as Error & { statusCode?: number };
      if (statusCode !== undefined) err.statusCode = statusCode;
      throw err;
    }
  }
}
