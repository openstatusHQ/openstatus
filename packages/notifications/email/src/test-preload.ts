/**
 * Test env setup. Import this FIRST so env vars are set before module-level
 * env validations fire on import.
 *
 * This package's env skips validation when NODE_ENV=test, and @openstatus/emails
 * validates the email provider config at module load.
 */
process.env.NODE_ENV = "test";
process.env.RESEND_API_KEY ??= "test-key";
