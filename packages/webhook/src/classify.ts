/**
 * What an attempt's result means for the delivery: `success` settles it,
 * `gone` fails it and disables the endpoint, `retry` backs off until the
 * deadline.
 */
export type DeliveryClassification = "success" | "retry" | "gone";

export type AttemptResult = { status: number } | { error: unknown };

/**
 * 2xx is success and 410 is gone. Every other status, and every thrown error
 * (timeout, network, a URL `safeFetch` blocks), is retried: a 4xx is often a
 * misdeploy the customer fixes within the deadline.
 */
export function classifyAttempt(result: AttemptResult): DeliveryClassification {
  if ("error" in result) return "retry";
  if (result.status >= 200 && result.status < 300) return "success";
  if (result.status === 410) return "gone";
  return "retry";
}
