import { getLogger } from "@logtape/logtape";
import {
  type ReceiveAlertEventResult,
  receiveAlertEvent,
} from "@openstatus/services/alert";
import { Hono } from "hono";

import { readCappedText } from "@/libs/heartbeat/capture";

const logger = getLogger("api-server");

export const MAX_INGEST_BODY_BYTES = 256 * 1024;

const TOKEN_PATTERN = /^[\w-]{16,64}$/;
const KIND_PATTERN = /^[a-z0-9-]{1,32}$/;

/** Alert sources post here; the per-token rate limit lives in `libs/middlewares/rate-limit.ts`. */
export const ingestRoute = new Hono();

ingestRoute.post("/:kind/:token", async (c) => {
  const kind = c.req.param("kind");
  const token = c.req.param("token");
  if (!KIND_PATTERN.test(kind) || !TOKEN_PATTERN.test(token)) {
    return c.text("Not Found", 404);
  }
  if (Number(c.req.header("content-length")) > MAX_INGEST_BODY_BYTES) {
    return c.text("Payload Too Large", 413);
  }
  const { text, truncated } = await readCappedText(
    c.req.raw,
    MAX_INGEST_BODY_BYTES,
  );
  if (truncated) return c.text("Payload Too Large", 413);

  let result: ReceiveAlertEventResult;
  try {
    result = await receiveAlertEvent({
      kind,
      token,
      headers: Object.fromEntries(c.req.raw.headers),
      rawBody: text ?? "",
    });
  } catch (error) {
    // a query error's message carries its params, so the token and body stay out of logs
    const scrubbed = {
      name: error instanceof Error ? error.name : typeof error,
      code: causeCode(error),
    };
    logger.error("Ingest failed", { error: scrubbed });
    c.get("sentry").captureException(
      Object.assign(new Error(`Ingest failed: ${scrubbed.name}`), scrubbed),
    );
    return c.text("Service Unavailable", 503);
  }
  switch (result.kind) {
    case "not-found":
      return c.text("Not Found", 404);
    case "rejected":
      return c.text("Unauthorized", 401);
    case "accepted":
      return c.json({ id: result.eventId }, 202);
  }
});

function causeCode(error: unknown): unknown {
  if (!(error instanceof Error)) return undefined;
  const cause = error.cause;
  return cause && typeof cause === "object" && "code" in cause
    ? cause.code
    : undefined;
}
