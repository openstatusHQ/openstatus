import { getLogger } from "@logtape/logtape";
import { AuditLog, Tinybird } from "@openstatus/tinybird";

import { env } from "../env";

const tb = new Tinybird({
  token: env().TINY_BIRD_API_KEY,
  baseUrl: env().TINYBIRD_URL,
});

export const checkerAudit = new AuditLog({ tb });

const logger = getLogger(["workflow"]);

export type AuditEvent = Extract<
  Parameters<typeof checkerAudit.publishAuditLog>[0],
  { action: string }
> & {
  // Set when it happened: left out, it becomes the time of publishing.
  timestamp: number;
};

/** Best-effort. Call it after alerts are sent: Tinybird retries can take ~24s. */
export async function publishAuditEvents(events: AuditEvent[]): Promise<void> {
  await Promise.all(
    events.map(async (event) => {
      try {
        await checkerAudit.publishAuditLog(event);
      } catch (error) {
        logger.warn("Failed to publish audit log", {
          id: event.id,
          action: event.action,
          error_message: error instanceof Error ? error.message : String(error),
        });
      }
    }),
  );
}
