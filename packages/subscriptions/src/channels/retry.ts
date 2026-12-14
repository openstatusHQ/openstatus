import { safeFetch } from "@openstatus/utils";
import { Effect, Schedule } from "effect";

export class WebhookSendError extends Error {
  readonly httpStatus?: number;
  /** Set when the request was never sent because it can never succeed. */
  readonly permanent: boolean;

  constructor(
    message: string,
    opts?: { httpStatus?: number; cause?: unknown; permanent?: boolean },
  ) {
    super(message, { cause: opts?.cause });
    this.name = "WebhookSendError";
    this.httpStatus = opts?.httpStatus;
    this.permanent = opts?.permanent ?? false;
  }
}

// Network errors and timeouts (no status) are transient; 5xx and 429 may clear.
// Other 4xx are client errors that won't succeed on retry.
const isRetryable = (err: WebhookSendError): boolean =>
  err.httpStatus === undefined ||
  err.httpStatus >= 500 ||
  err.httpStatus === 429;

/** Whether sending the same request again may succeed. */
export function isRetryableWebhookError(err: WebhookSendError): boolean {
  return !err.permanent && isRetryable(err);
}

const describeFailure = (status: number) =>
  status >= 300 && status < 400
    ? `Webhook redirected (${status}); only 307/308 to the same host are followed`
    : `Webhook returned ${status}`;

const retryPolicy = {
  schedule: Schedule.exponential("200 millis").pipe(Schedule.jittered),
  times: 3,
  while: isRetryable,
};

/**
 * POST to a webhook with exponential-backoff retries on transient failures.
 * Rejects with `WebhookSendError` once retries are exhausted.
 */
export function postWebhookWithRetry(opts: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<void> {
  const send = Effect.tryPromise({
    try: (signal) =>
      safeFetch(opts.url, {
        method: "POST",
        headers: opts.headers,
        body: opts.body,
        signal,
      }),
    catch: (cause) => new WebhookSendError("Webhook request failed", { cause }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: `${opts.timeoutMs} millis`,
      orElse: () =>
        Effect.fail(
          new WebhookSendError(`Webhook timed out after ${opts.timeoutMs}ms`),
        ),
    }),
    Effect.flatMap((response) =>
      response.ok
        ? Effect.void
        : Effect.fail(
            new WebhookSendError(describeFailure(response.status), {
              httpStatus: response.status,
            }),
          ),
    ),
    Effect.retry(retryPolicy),
  );

  return Effect.runPromise(send);
}

/**
 * One POST, no retry: the caller owns retries (the outbox row is the retry).
 * Rejects with `WebhookSendError`; its message never contains the URL.
 */
export async function postWebhookOnce(opts: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<void> {
  const timeout = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, timeout])
    : timeout;
  let response: Response;
  try {
    response = await safeFetch(opts.url, {
      method: "POST",
      headers: opts.headers,
      body: opts.body,
      signal,
    });
  } catch (cause) {
    throw new WebhookSendError(
      timeout.aborted
        ? `Webhook timed out after ${opts.timeoutMs}ms`
        : "Webhook request failed",
      { cause },
    );
  }
  await response.body?.cancel().catch(() => undefined);
  if (!response.ok) {
    throw new WebhookSendError(describeFailure(response.status), {
      httpStatus: response.status,
    });
  }
}
