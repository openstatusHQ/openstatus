import { Resend } from "resend";

import { env } from "./env";
import { MailKiteClient } from "./mailkite-client";
import {
  type EmailProvider,
  resolveEmailProviderConfig,
} from "./provider-config";

export type { EmailProvider } from "./provider-types";

export type EmailTransport = Resend | MailKiteClient;

function buildTransport(config: {
  provider: EmailProvider;
  apiKey: string;
}): EmailTransport {
  return config.provider === "mailkite"
    ? new MailKiteClient({ apiKey: config.apiKey })
    : new Resend(config.apiKey);
}

export function createEmailTransport(
  opts: { apiKey?: string; provider?: EmailProvider } = {},
): { provider: EmailProvider; client: EmailTransport } {
  if (opts.provider !== undefined || opts.apiKey !== undefined) {
    // An explicit apiKey without a provider keeps the historical Resend path.
    const provider = opts.provider ?? "resend";
    const apiKey =
      opts.apiKey ??
      (provider === "mailkite" ? env.MAILKITE_API_KEY : env.RESEND_API_KEY);
    const config = resolveEmailProviderConfig({
      EMAIL_PROVIDER: provider,
      RESEND_API_KEY: provider === "resend" ? apiKey : undefined,
      MAILKITE_API_KEY: provider === "mailkite" ? apiKey : undefined,
    });
    return { provider: config.provider, client: buildTransport(config) };
  }

  const config = resolveEmailProviderConfig(env);
  return { provider: config.provider, client: buildTransport(config) };
}
