import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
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

/** Minimal Expo push sender. Injectable so tests never hit the network. */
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
  });
  if (!res.ok) return { deviceNotRegistered: false };
  const body = (await res.json().catch(() => null)) as {
    data?: { status?: string; details?: { error?: string } }[];
  } | null;
  const ticket = body?.data?.[0];
  return {
    deviceNotRegistered:
      ticket?.status === "error" &&
      ticket.details?.error === "DeviceNotRegistered",
  };
};

/**
 * Sends a test push to the caller's own installation and records the
 * nonce the app must echo back via `acknowledgeTestPush`.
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
  const now = new Date();
  const testNonce = crypto.randomUUID();

  return withTransaction(ctx, async (tx) => {
    await assertActorInWorkspace(tx, ctx);
    const existing = await getOwnDevice(tx, ctx, parsed.installationId);
    if (!existing.expoPushToken) {
      const updated = await tx
        .update(oncallDevice)
        .set({ testNonce, testSentAt: now, updatedAt: now })
        .where(eq(oncallDevice.id, existing.id))
        .returning()
        .get();
      if (updated) {
        await emitAudit(tx, ctx, {
          action: "oncall_device.update",
          entityType: "oncall_device",
          entityId: updated.id,
          before: existing,
          after: updated,
        });
      }
      return { testNonce, sentAt: now.toISOString() };
    }

    const result = await sender({
      token: existing.expoPushToken,
      nonce: testNonce,
    });

    const updated = await tx
      .update(oncallDevice)
      .set({
        testNonce,
        testSentAt: now,
        tokenInvalidatedAt: result.deviceNotRegistered
          ? now
          : existing.tokenInvalidatedAt,
        updatedAt: now,
      })
      .where(eq(oncallDevice.id, existing.id))
      .returning()
      .get();
    if (!updated) throw new Error("Failed to update oncall device");

    await emitAudit(tx, ctx, {
      action: "oncall_device.update",
      entityType: "oncall_device",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return { testNonce, sentAt: now.toISOString() };
  });
}
