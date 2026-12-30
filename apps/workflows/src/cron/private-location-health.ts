import { getLogger } from "@logtape/logtape";
import { EmailClient } from "@openstatus/emails";
import { NotFoundError, type ServiceContext } from "@openstatus/services";
import { listMembers } from "@openstatus/services/member";
import {
  countScheduledMonitors,
  listReportingPrivateLocations,
  setPrivateLocationStatus,
} from "@openstatus/services/private-location";
import { systemContext } from "@openstatus/services/workspace";
import type { Context } from "hono";

import { env } from "../env";
import { reportBackgroundError, runSentryCron } from "../lib/sentry";

const logger = getLogger(["workflow", "private-location-health"]);

export const emailClient = new EmailClient({ apiKey: env().RESEND_API_KEY });

// Agents fetch their monitors every 10 min, so one missed fetch must not alert.
// The dashboard mirrors it as PRIVATE_LOCATION_STALE_MS.
export const STALE_THRESHOLD_MS = 30 * 60 * 1000;

type HealthSummary = { checked: number; toError: number; toActive: number };

/**
 * Flip private-location status from the agent heartbeat and email members on
 * every transition. Locations whose agent has never reached us
 * (`lastSeenAt IS NULL`) keep their initial `error` status and are skipped;
 * the agent's first monitor fetch or ingest sets `lastSeenAt`.
 */
export async function runPrivateLocationHealth(
  now: Date = new Date(),
): Promise<HealthSummary> {
  const locations = await listReportingPrivateLocations();

  const summary: HealthSummary = {
    checked: locations.length,
    toError: 0,
    toActive: 0,
  };

  for (const location of locations) {
    if (location.lastSeenAt === null || location.workspaceId === null) continue;

    const stale =
      now.getTime() - location.lastSeenAt.getTime() > STALE_THRESHOLD_MS;
    const nextStatus =
      location.status === "active" && stale
        ? "error"
        : location.status === "error" && !stale
          ? "active"
          : null;

    if (nextStatus === null) continue;

    // A deleted workspace skips its location; any other error stops the run.
    const ctx = await systemContext(
      location.workspaceId,
      "private-location-health",
    ).catch((error) => {
      if (error instanceof NotFoundError) return null;
      throw error;
    });
    if (!ctx) continue;

    await setPrivateLocationStatus({
      ctx,
      input: { id: location.id, status: nextStatus },
    });

    if (nextStatus === "error") summary.toError++;
    else summary.toActive++;

    const monitorCount = await countScheduledMonitors({
      ctx,
      privateLocationId: location.id,
    });

    await notifyMembers({
      ctx,
      monitorCount,
      locationName: location.name,
      status: nextStatus === "error" ? "error" : "recovered",
      lastSeenAt: location.lastSeenAt,
    });
  }

  return summary;
}

async function notifyMembers(args: {
  ctx: ServiceContext;
  locationName: string;
  status: "error" | "recovered";
  lastSeenAt: Date;
  monitorCount: number;
}) {
  const members = await listMembers({ ctx: args.ctx });
  const to = members
    .map((m) => m.user.email)
    .filter((email): email is string => !!email && email.trim() !== "");

  if (to.length === 0) return;

  try {
    await emailClient.sendPrivateLocationAlert({
      to,
      locationName: args.locationName,
      status: args.status,
      lastSeenAt: args.lastSeenAt,
      monitorCount: args.monitorCount,
    });
  } catch (error) {
    logger.error("Failed to send private location alert", {
      workspace_id: args.ctx.workspace.id,
      location_name: args.locationName,
      error_message: error instanceof Error ? error.message : String(error),
    });
    void reportBackgroundError(
      `private-location-health: email failed for ${args.locationName}`,
    );
  }
}

export async function handlePrivateLocationHealthCron(c: Context) {
  const { cronCompleted, cronFailed } = runSentryCron(
    "private-location-health",
  );

  // Background chain: must not capture `c` — the handler returns 200 before
  // this resolves (see uptime-freeze.ts).
  void runPrivateLocationHealth()
    .then((summary) => {
      logger.info(
        "private-location-health complete: checked={checked} toError={toError} toActive={toActive}",
        summary,
      );
      void cronCompleted();
    })
    .catch((error) => {
      logger.error("private-location-health errored: {message}", {
        message: error instanceof Error ? error.message : String(error),
      });
      void reportBackgroundError(
        `private-location-health failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      void cronFailed();
    });

  return c.json({ success: true }, 200);
}
