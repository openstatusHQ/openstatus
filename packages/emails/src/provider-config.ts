import type { EmailProvider } from "./provider-types";

export type { EmailProvider } from "./provider-types";

export interface EmailProviderEnv {
  EMAIL_PROVIDER?: string | null | undefined;
  RESEND_API_KEY?: string | null | undefined;
  MAILKITE_API_KEY?: string | null | undefined;
}

export interface ResolvedEmailProviderConfig {
  provider: EmailProvider;
  apiKey: string;
}

function nonEmpty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Resolves which email provider to use and validates its key. Resend stays
 * the default when configured; MailKite is used when selected or when it is
 * the only configured provider.
 */
export function resolveEmailProviderConfig(
  input: EmailProviderEnv,
): ResolvedEmailProviderConfig {
  const resendKey = nonEmpty(input.RESEND_API_KEY);
  const mailkiteKey = nonEmpty(input.MAILKITE_API_KEY);
  const configured = nonEmpty(input.EMAIL_PROVIDER);

  if (
    configured !== undefined &&
    configured !== "resend" &&
    configured !== "mailkite"
  ) {
    throw new Error(
      `EMAIL_PROVIDER must be "resend" or "mailkite" (received "${configured}")`,
    );
  }

  if (!configured && !resendKey && !mailkiteKey) {
    throw new Error(
      "No email provider configured. Set RESEND_API_KEY (default provider) or MAILKITE_API_KEY to enable email sending.",
    );
  }

  const provider: EmailProvider =
    configured ?? (resendKey ? "resend" : "mailkite");

  if (provider === "mailkite") {
    if (!mailkiteKey) {
      throw new Error(
        'EMAIL_PROVIDER="mailkite" requires MAILKITE_API_KEY to be set.',
      );
    }
    return { provider, apiKey: mailkiteKey };
  }

  if (!resendKey) {
    throw new Error(
      'EMAIL_PROVIDER="resend" requires RESEND_API_KEY to be set.',
    );
  }
  return { provider, apiKey: resendKey };
}
