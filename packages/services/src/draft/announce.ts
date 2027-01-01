import { and, eq } from "@openstatus/db";
import { type Draft, draft, incident } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { type SlackClientFactory, escapeMrkdwn } from "../incident/slack-flow";
import { getSlackConnection } from "../integration/slack-connection";
import { toDraftView } from "./internal";

const incidentIdOf = (input: unknown): number | null => {
  const id = (input as { incidentId?: unknown } | null)?.incidentId;
  return typeof id === "number" ? id : null;
};

/**
 * Tells an open incident's Slack channel that an agent's draft waits for
 * review. Best effort: returns whether a message was posted. See docs/DRAFTS.md.
 */
export async function announceDraftForReview(args: {
  ctx: ServiceContext;
  draft: Pick<Draft, "id">;
  clientFor: SlackClientFactory;
  dashboardUrl: string;
}): Promise<boolean> {
  const { ctx } = args;
  requireScope(ctx, "incidents:draft");
  try {
    const db = getReadDb(ctx);
    const row = await db
      .select()
      .from(draft)
      .where(
        and(
          eq(draft.id, args.draft.id),
          eq(draft.workspaceId, ctx.workspace.id),
        ),
      )
      .get();
    // a person who saved a draft knows it exists
    if (!row || row.status !== "pending" || row.draftedBy !== "agent") {
      return false;
    }
    const named = incidentIdOf(row.input);
    const linkedTo =
      named !== null
        ? eq(incident.id, named)
        : row.subjectType === "status_report" && row.subjectId
          ? eq(incident.statusReportId, row.subjectId)
          : null;
    if (linkedTo === null) return false;
    const open = await db
      .select()
      .from(incident)
      .where(and(eq(incident.workspaceId, ctx.workspace.id), linkedTo))
      .get();
    if (!open || open.closedAt || open.status === "resolved") return false;
    const channel = open.slackChannelId;
    if (!channel) return false;

    const connection = await getSlackConnection({ ctx });
    if (!connection || connection.teamId !== open.slackTeamId) return false;
    const title = toDraftView(row).summary?.title ?? row.verb;
    const url = `${args.dashboardUrl}/drafts/${row.id}`;
    const posted = await args.clientFor(connection.botToken).chat.postMessage({
      channel,
      text: `:memo: A draft is waiting for review: *${escapeMrkdwn(title)}*. Nothing is public until someone publishes it. <${url}|Review and publish>`,
    });
    return posted.ok === true;
  } catch {
    // The draft is the record; the channel message is a courtesy.
    return false;
  }
}
