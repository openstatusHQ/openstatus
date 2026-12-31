import { getLogger } from "@logtape/logtape";
import { selectWorkspaceSchema } from "@openstatus/db/src/schema";
import type { ServiceContext } from "@openstatus/services";
import { getWorkspaceRowById } from "@openstatus/services/workspace";
import type { WebClient } from "@slack/web-api";

import type { PendingAction } from "./confirmation-store";
import type { SlackActor } from "./require-slack-member";

const logger = getLogger(["api-server", "slack", "service-adapter"]);

/** The message's permalink, or `undefined`: a missing link never fails a write. */
export async function permalinkFor(
  slack: Pick<WebClient, "chat">,
  channel: string,
  ts: string,
): Promise<string | undefined> {
  try {
    const res = await slack.chat.getPermalink({ channel, message_ts: ts });
    return res.permalink;
  } catch (error) {
    logger.warn("slack failed to fetch a permalink", { error, channel });
    return undefined;
  }
}

/**
 * Build a `ServiceContext` for a Slack-originated action. Loads the
 * workspace fresh since `PendingAction` only stores its id, and we want
 * services to see the latest plan/limits state at execution time. The
 * card is updated in place with the result, so its permalink is the actor's.
 */
export function toServiceCtx(args: {
  pending: PendingAction;
  actor: SlackActor;
  slack: Pick<WebClient, "chat">;
  channelId: string;
  messageTs: string;
  requestId?: string;
}): Promise<ServiceContext> {
  return toWorkspaceCtx({ ...args, workspaceId: args.pending.workspaceId });
}

/** The same for a click that has no pending action, e.g. on a draft's card. */
export async function toWorkspaceCtx(args: {
  workspaceId: number;
  actor: SlackActor;
  slack: Pick<WebClient, "chat">;
  channelId: string;
  messageTs: string;
  requestId?: string;
}): Promise<ServiceContext> {
  const [row, permalink] = await Promise.all([
    getWorkspaceRowById(args.workspaceId),
    permalinkFor(args.slack, args.channelId, args.messageTs),
  ]);
  if (!row) {
    throw new Error(
      `slack: workspace ${args.workspaceId} not found at action execute time`,
    );
  }
  return {
    workspace: selectWorkspaceSchema.parse(row),
    actor: { ...args.actor, permalink },
    requestId: args.requestId,
  };
}
