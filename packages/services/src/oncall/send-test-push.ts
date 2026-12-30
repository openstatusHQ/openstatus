import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, getReadDb, withTransaction } from "../context";
import { ConflictError, PreconditionFailedError } from "../errors";
import {
  assertActorInWorkspace,
  getOwnDevice,
  requireGrantId,
} from "./internal";
import { type SendTestPushInput, sendTestPushInputSchema } from "./schemas";

export type TestPushSenderResult = { deviceNotRegistered: boolean };
export type TestPushSender = (args: {
  token: string;
  nonce: string;
}) => Promise<TestPushSenderResult>;

const EXPO_PUSH_TIMEOUT_MS = 10_000;

/**
 * Minimal Expo push sender. Injectable so tests never hit the network.
 * Throws on any transport/HTTP failure or non-ok ticket — a push counts
 * as sent only when Expo accepts it with an `ok` ticket. The
 * `DeviceNotRegistered` error ticket is the one failure reported
 * in-band so the caller can invalidate the stored token.
 */
export const sendExpoTestPush: TestPushSender = async ({ token, nonce }) => {
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify([
      {
        to: token,
        sound: "default",
        title: "OpenStatus On-Call",
        body: "Test notification — tap to confirm delivery.",
        data: { testNonce: nonce },
      },
    ]),
    signal: AbortSignal.timeout(EXPO_PUSH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(
      `Expo push request failed: ${res.status} ${res.statusText}`,
    );
  }
  const body = (await res.json().catch(() => null)) as {
    data?: { status?: string; details?: { error?: string } }[];
  } | null;
  const ticket = body?.data?.[0];
  if (!ticket || typeof ticket.status !== "string") {
    throw new Error("Expo push returned an invalid ticket");
  }
  if (ticket.status === "error") {
    if (ticket.details?.error === "DeviceNotRegistered") {
      return { deviceNotRegistered: true };
    }
    throw new Error(
      `Expo push rejected the notification: ${ticket.details?.error ?? "unknown error"}`,
    );
  }
  if (ticket.status !== "ok") {
    throw new Error("Expo push returned an invalid ticket");
  }
  return { deviceNotRegistered: false };
};

/**
 * Sends a test push to the caller's own installation and records the
 * nonce the app must echo back via `acknowledgeTestPush`.
 *
 * The network call runs outside any transaction (never hold the write
 * lock across it); the binding + token are rechecked before stamping.
 */
export async function sendTestPush(
  args: { ctx: ServiceContext; input: SendTestPushInput },
  opts: { sender?: TestPushSender } = {},
): Promise<{ testNonce: string; sentAt: string }> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireGrantId(ctx);

  const parsed = sendTestPushInputSchema.parse(args.input);
  const sender = opts.sender ?? sendExpoTestPush;
  const testNonce = crypto.randomUUID();

  // Read phase: own-device binding, membership, and token presence.
  const readDb = getReadDb(ctx);
  await assertActorInWorkspace(readDb, ctx);
  const existing = await getOwnDevice(readDb, ctx, parsed.installationId);
  if (!existing.expoPushToken) {
    throw new PreconditionFailedError(
      "Device has no Expo push token; register the device with a token before sending a test push",
    );
  }
  const token = existing.expoPushToken;

  const result = await sender({ token, nonce: testNonce });

  const now = new Date();
  return withTransaction(ctx, async (tx) => {
    const current = await getOwnDevice(tx, ctx, parsed.installationId);
    if (current.id !== existing.id || current.expoPushToken !== token) {
      throw new ConflictError(
        "Device binding changed while sending the test push; retry",
      );
    }

    const updated = await tx
      .update(oncallDevice)
      .set({
        testNonce,
        testSentAt: now,
        tokenInvalidatedAt: result.deviceNotRegistered
          ? now
          : current.tokenInvalidatedAt,
        updatedAt: now,
      })
      .where(eq(oncallDevice.id, current.id))
      .returning()
      .get();
    if (!updated) throw new Error("Failed to update oncall device");

    await emitAudit(tx, ctx, {
      action: "oncall_device.update",
      entityType: "oncall_device",
      entityId: updated.id,
      before: current,
      after: updated,
    });
    return { testNonce, sentAt: now.toISOString() };
  });
}
