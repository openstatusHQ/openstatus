import { getLogger } from "@logtape/logtape";
import type { ServiceContext } from "@openstatus/services";
import type { AnyAgentTool } from "@openstatus/services/agent-tools";
import type { WebClient } from "@slack/web-api";

import { runInBackground } from "@/libs/background";

import type { SlackConfig } from "./config";
import { recordCreated } from "./confirmation-store";
import { afterIncidentTool } from "./incident-slack";
import { nextStepBlocks } from "./next-steps";
import { renderToolResult } from "./presenters";
import { createdRecordFrom } from "./thread-memory";

const logger = getLogger("api-server");

/**
 * Show on its card what a write tool did, and run what follows from it: the
 * thread's memory of what exists, the next-step buttons, the incident
 * follow-ups. One path for a change approved on a card and for a draft
 * published from one, so neither loses a step the other has.
 */
export async function presentToolResult(args: {
  tool: AnyAgentTool;
  ctx: ServiceContext;
  input: unknown;
  /** The tool's output for a change that is live (`state: "published"`). */
  output: unknown;
  notified: boolean;
  slack: WebClient;
  config: SlackConfig;
  teamId: string;
  channelId: string;
  messageTs: string;
  /** Unknown for a card whose pending action is gone; the memory is skipped. */
  threadTs?: string;
}): Promise<void> {
  const { tool, ctx, input, output, slack, channelId, messageTs } = args;
  const text = await renderToolResult({
    tool,
    ctx,
    input,
    output,
    notify: args.notified,
  });

  // Before the card update: the record exists even if Slack fails to redraw.
  const created =
    typeof output === "object" && output !== null
      ? createdRecordFrom(tool.name, output)
      : undefined;
  if (created && args.threadTs) {
    await recordCreated(args.threadTs, created).catch((error) =>
      logger.warn("slack created record failed", { error, ...created }),
    );
  }

  await slack.chat.update({
    channel: channelId,
    ts: messageTs,
    text,
    blocks:
      (typeof output === "object" && output !== null
        ? nextStepBlocks(tool.name, output, text)
        : undefined) ?? [],
  });

  if (
    typeof output === "object" &&
    output !== null &&
    typeof input === "object" &&
    input !== null
  ) {
    runInBackground(
      "incident-follow-up",
      () =>
        afterIncidentTool({
          ctx,
          toolName: tool.name,
          input,
          output,
          config: args.config,
          slack,
          teamId: args.teamId,
          channelId,
          threadTs: args.threadTs,
        }),
      { toolName: tool.name },
    );
  }
}
