import "./test-preload.ts";
import { Resend } from "resend";
import { describe, expect, test } from "vitest";

import { EmailClient } from "./client";
import { MailKiteClient } from "./mailkite-client";
import { resolveEmailProviderConfig } from "./provider-config";

describe("resolveEmailProviderConfig", () => {
  test("uses Resend by default when both keys are configured", () => {
    expect(
      resolveEmailProviderConfig({
        RESEND_API_KEY: "re_test",
        MAILKITE_API_KEY: "mk_test",
      }),
    ).toEqual({ provider: "resend", apiKey: "re_test" });
  });

  test("uses Resend when it is the only configured provider", () => {
    expect(resolveEmailProviderConfig({ RESEND_API_KEY: "re_test" })).toEqual({
      provider: "resend",
      apiKey: "re_test",
    });
  });

  test("uses MailKite when it is the only configured provider", () => {
    expect(resolveEmailProviderConfig({ MAILKITE_API_KEY: "mk_test" })).toEqual(
      { provider: "mailkite", apiKey: "mk_test" },
    );
  });

  test("honours EMAIL_PROVIDER=mailkite over a configured Resend key", () => {
    expect(
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "mailkite",
        RESEND_API_KEY: "re_test",
        MAILKITE_API_KEY: "mk_test",
      }),
    ).toEqual({ provider: "mailkite", apiKey: "mk_test" });
  });

  test("honours EMAIL_PROVIDER=resend over a configured MailKite key", () => {
    expect(
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "resend",
        RESEND_API_KEY: "re_test",
        MAILKITE_API_KEY: "mk_test",
      }),
    ).toEqual({ provider: "resend", apiKey: "re_test" });
  });

  test("treats empty values as unset and trims keys", () => {
    expect(
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "",
        RESEND_API_KEY: "",
        MAILKITE_API_KEY: "  mk_test  ",
      }),
    ).toEqual({ provider: "mailkite", apiKey: "mk_test" });
  });

  test("throws a clear error when no provider is configured", () => {
    expect(() => resolveEmailProviderConfig({})).toThrow(
      /No email provider configured/,
    );
    expect(() =>
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "",
        RESEND_API_KEY: " ",
      }),
    ).toThrow(/No email provider configured/);
  });

  test("throws when the selected provider is missing its key", () => {
    expect(() =>
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "mailkite",
        RESEND_API_KEY: "re_test",
      }),
    ).toThrow(/EMAIL_PROVIDER="mailkite" requires MAILKITE_API_KEY/);

    expect(() =>
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "resend",
        MAILKITE_API_KEY: "mk_test",
      }),
    ).toThrow(/EMAIL_PROVIDER="resend" requires RESEND_API_KEY/);
  });

  test("throws on an unknown provider", () => {
    expect(() =>
      resolveEmailProviderConfig({
        EMAIL_PROVIDER: "smtp",
        RESEND_API_KEY: "re_test",
      }),
    ).toThrow(/EMAIL_PROVIDER must be "resend" or "mailkite"/);
  });
});

describe("EmailClient provider selection", () => {
  test("keeps the Resend default for explicit apiKey-only construction", () => {
    const client = new EmailClient({ apiKey: "re_test_123" });
    expect(client.provider).toBe("resend");
    expect(client.client).toBeInstanceOf(Resend);
  });

  test("uses the env-selected provider by default", () => {
    const client = new EmailClient();
    expect(client.provider).toBe("resend");
    expect(client.client).toBeInstanceOf(Resend);
  });

  test("creates a MailKite client when explicitly selected", () => {
    const client = new EmailClient({
      provider: "mailkite",
      apiKey: "mk_test_123",
    });
    expect(client.provider).toBe("mailkite");
    expect(client.client).toBeInstanceOf(MailKiteClient);
  });

  test("throws a clear error when the selected provider has no key", () => {
    expect(() => new EmailClient({ provider: "mailkite" })).toThrow(
      /MAILKITE_API_KEY/,
    );
  });
});
