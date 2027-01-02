import type React from "react";
import { render } from "react-email";
import { Resend } from "resend";

import { env } from "./env";
import { createEmailTransport } from "./provider";

const configuredTransport = createEmailTransport();

export const mailer = configuredTransport.client;
export const emailProvider = configuredTransport.provider;

export interface Emails {
  react: React.JSX.Element;
  subject: string;
  to: string[];
  from: string;
  reply_to?: string;
}

export type EmailHtml = {
  html: string;
  subject: string;
  to: string;
  from: string;
  reply_to?: string;
};
// Indirection so tests can enable delivery against a stubbed email client.
export const delivery = {
  enabled: () => env.NODE_ENV === "production",
};

export interface SendOptions {
  /** Resend keeps keys for 24h; a replay with the same key is a no-op. */
  idempotencyKey?: string;
  /** ISO 8601. Resend schedules at most 30 days out. */
  scheduledAt?: string;
  /** Throw instead of logging, so a webhook caller fails and gets redelivered. */
  throwOnError?: boolean;
}

/** Returns the provider email id, or undefined when nothing was sent. */
export const sendEmail = async (
  { reply_to, ...email }: Emails,
  opts: SendOptions = {},
) => {
  if (!delivery.enabled()) return;
  if (opts.scheduledAt && emailProvider === "mailkite") {
    const message = "Scheduled email is not supported by MailKite";
    if (opts.throwOnError) throw new Error(message);
    console.error(message);
    return;
  }
  const { data, error } = await mailer.emails.send(
    {
      ...email,
      ...(reply_to ? { replyTo: reply_to } : {}),
      ...(opts.scheduledAt ? { scheduledAt: opts.scheduledAt } : {}),
    },
    opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : undefined,
  );
  // Same key, different body: the first send already went out.
  if (error && error.name !== "invalid_idempotent_request") {
    if (opts.throwOnError) {
      throw new Error(
        `Error sending email "${email.subject}": ${error.message}`,
      );
    }
    console.error(`Error sending email "${email.subject}":`, error);
  }
  return data?.id;
};

/** True when the email is cancelled, so the caller may forget its id. */
export const cancelScheduledEmail = async (id: string) => {
  if (!delivery.enabled()) return false;
  if (emailProvider !== "resend" || !(mailer instanceof Resend)) {
    console.error("Cancelling scheduled email is not supported by MailKite");
    return false;
  }
  const { error } = await mailer.emails.cancel(id);
  if (error) console.error(`Error cancelling scheduled email ${id}:`, error);
  return !error;
};

export const sendBatchEmailHtml = async (
  emails: EmailHtml[],
  opts: Pick<SendOptions, "idempotencyKey"> = {},
) => {
  if (!delivery.enabled() || emails.length === 0) return;
  const { error } = await mailer.batch.send(
    emails.map(({ reply_to, ...email }) => ({
      ...email,
      ...(reply_to ? { replyTo: reply_to } : {}),
    })),
    opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : undefined,
  );
  if (error && error.name !== "invalid_idempotent_request") {
    console.error(`Error sending batch of ${emails.length} emails:`, error);
  }
};

// TODO: delete in favor of sendBatchEmailHtml
export const sendEmailHtml = async (emails: EmailHtml[]) => {
  if (!delivery.enabled()) return;

  const { error } = await mailer.batch.send(
    emails.map(({ reply_to, ...email }) => ({
      ...email,
      ...(reply_to ? { replyTo: reply_to } : {}),
    })),
  );
  if (error && error.name !== "invalid_idempotent_request") {
    console.error(`Error sending batch of ${emails.length} emails:`, error);
  }
};

export const sendWithRender = async (email: Emails) => {
  if (!delivery.enabled()) return;
  const { react, reply_to, ...rest } = email;
  const html = await render(react);
  await mailer.emails.send({
    ...rest,
    ...(reply_to ? { replyTo: reply_to } : {}),
    html,
  });
};
