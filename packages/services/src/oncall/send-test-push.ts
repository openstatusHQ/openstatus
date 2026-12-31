import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, getReadDb, withTransaction } from "../context";
import { ConflictError, PreconditionFailedError } from "../errors";
import { requireFeature } from "../features";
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
 * A `pending:` marker older than this is the wreckage of a send whose
 * process died mid-flight; the next send takes it over instead of
 * wedging the device behind "already in progress" forever. The sender
 * itself times out at half of this.
 */
const PENDING_STALE_MS = 30_000;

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
  requireFeature(ctx, "alerts");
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

  // Persist the nonce before sending so an acknowledgement arriving
  // while delivery is still pending finds it. The stored value carries
  // a `pending:<nonce>@<startedMs>` marker while in flight (stripped on
  // success), which serializes sends per device: a second send cannot
  // start until the first settles, so failure rollback always restores
  // the nonce that immediately preceded this send. A marker older than
  // `PENDING_STALE_MS` is a send whose process died; the next send takes
  // it over instead of wedging the device. No transaction is held open
  // across the network request.
  const pendingNonce = `pending:${testNonce}@${Date.now()}`;
  let rollbackNonce: string | null | undefined;
  await withTransaction(ctx, async (tx) => {
    const current = await getOwnDevice(tx, ctx, parsed.installationId);
    if (current.id !== existing.id || current.expoPushToken !== token) {
      throw new ConflictError(
        "Device binding changed while sending the test push; retry",
      );
    }
    if (current.testNonce?.startsWith("pending:")) {
      const marker = current.testNonce.slice("pending:".length);
      const sep = marker.lastIndexOf("@");
      // A marker without a timestamp is pre-stamping in-flight state:
      // treat it as stale.
      const startedAt = sep === -1 ? 0 : Number(marker.slice(sep + 1));
      if (Date.now() - startedAt < PENDING_STALE_MS) {
        throw new ConflictError("A test push is already in progress; retry");
      }
      // Take over: on failure restore the nonce the dead send replaced,
      // never the dead marker itself.
      rollbackNonce = sep === -1 ? marker : marker.slice(0, sep);
    } else {
      rollbackNonce = current.testNonce;
    }
    await tx
      .update(oncallDevice)
      .set({ testNonce: pendingNonce, updatedAt: new Date() })
      .where(eq(oncallDevice.id, current.id))
      .run();
  });

  const restoreNonce = async (invalidateToken: boolean) => {
    const now = new Date();
    await withTransaction(ctx, async (tx) => {
      const current = await getOwnDevice(tx, ctx, parsed.installationId);
      // A newer send owns the nonce now; never clobber it.
      if (current.testNonce !== pendingNonce) return;
      const patch: Partial<typeof oncallDevice.$inferInsert> = {
        testNonce: rollbackNonce ?? null,
        updatedAt: now,
      };
      // Only invalidate the exact token Expo rejected; never a rotated one.
      if (invalidateToken && current.expoPushToken === token) {
        patch.tokenInvalidatedAt = now;
      }
      const updated = await tx
        .update(oncallDevice)
        .set(patch)
        .where(eq(oncallDevice.id, current.id))
        .returning()
        .get();
      if (updated) {
        await emitAudit(tx, ctx, {
          action: "oncall_device.update",
          entityType: "oncall_device",
          entityId: updated.id,
          before: current,
          after: updated,
        });
      }
    });
  };

  let result: TestPushSenderResult;
  try {
    result = await sender({ token, nonce: testNonce });
  } catch (err) {
    await restoreNonce(false);
    throw err;
  }

  if (result.deviceNotRegistered) {
    await restoreNonce(true);
    throw new PreconditionFailedError(
      "Expo reported the device is not registered for push notifications; re-register the device",
    );
  }

  const now = new Date();
  return withTransaction(ctx, async (tx) => {
    const current = await getOwnDevice(tx, ctx, parsed.installationId);
    if (current.id !== existing.id || current.expoPushToken !== token) {
      throw new ConflictError(
        "Device binding changed while sending the test push; retry",
      );
    }
    if (current.testNonce !== pendingNonce) {
      throw new ConflictError("A newer test push superseded this one; retry");
    }

    const updated = await tx
      .update(oncallDevice)
      .set({
        // Strip the in-flight marker: the plain nonce is now the sent one.
        testNonce,
        testSentAt: now,
        tokenInvalidatedAt: current.tokenInvalidatedAt,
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
