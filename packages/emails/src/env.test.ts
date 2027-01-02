import { afterEach, describe, expect, test, vi } from "vitest";

const KEYS = [
  "RESEND_API_KEY",
  "MAILKITE_API_KEY",
  "EMAIL_PROVIDER",
  "EMAIL_FROM",
] as const;

const original: Record<string, string | undefined> = {};
for (const key of KEYS) original[key] = process.env[key];
const originalNodeEnv = process.env.NODE_ENV;

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  process.env.NODE_ENV = "test";
  for (const key of KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  vi.resetModules();
  process.env.NODE_ENV = originalNodeEnv;
  for (const key of KEYS) {
    const value = original[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("env provider selection", () => {
  test("selects MailKite from env and constructs a MailKite client", async () => {
    setEnv({
      MAILKITE_API_KEY: "mk_env_test",
      EMAIL_PROVIDER: "mailkite",
    });
    const [{ EmailClient }, { MailKiteClient }] = await Promise.all([
      import("./client"),
      import("./mailkite-client"),
    ]);
    const client = new EmailClient();
    expect(client.provider).toBe("mailkite");
    expect(client.client).toBeInstanceOf(MailKiteClient);
  });

  test("selects Resend by default when RESEND_API_KEY is set", async () => {
    setEnv({ RESEND_API_KEY: "re_env_test" });
    const [{ EmailClient }, { Resend }] = await Promise.all([
      import("./client"),
      import("resend"),
    ]);
    const client = new EmailClient();
    expect(client.provider).toBe("resend");
    expect(client.client).toBeInstanceOf(Resend);
  });

  test("fails with a clear error when no provider is configured", async () => {
    setEnv({});
    await expect(import("./env")).rejects.toThrow(
      /No email provider configured/,
    );
  });

  test("fails when EMAIL_PROVIDER=mailkite has no key", async () => {
    setEnv({
      EMAIL_PROVIDER: "mailkite",
      RESEND_API_KEY: "re_env_test",
    });
    await expect(import("./env")).rejects.toThrow(
      /EMAIL_PROVIDER="mailkite" requires MAILKITE_API_KEY/,
    );
  });

  test("fails when EMAIL_PROVIDER=resend has no key", async () => {
    setEnv({
      EMAIL_PROVIDER: "resend",
      MAILKITE_API_KEY: "mk_env_test",
    });
    await expect(import("./env")).rejects.toThrow(
      /EMAIL_PROVIDER="resend" requires RESEND_API_KEY/,
    );
  });
});
