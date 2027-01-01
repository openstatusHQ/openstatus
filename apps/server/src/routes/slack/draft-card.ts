import { getLogger } from "@logtape/logtape";
import { type ServiceContext, ServiceError } from "@openstatus/services";
import {
  type AnyAgentTool,
  agentTools,
  draftUrl,
} from "@openstatus/services/agent-tools";
import {
  type DraftView,
  discardDraft,
  getDraft,
  publishDraft,
  updateDraft,
} from "@openstatus/services/draft";
import { type ModalView, WebClient } from "@slack/web-api";

import {
  type Block,
  buildLinkAccountBlocks,
  buildPlainDraftBlocks,
  LINK_ACCOUNT_TEXT,
  type ParsedDraftCardAction,
} from "./blocks";
import type { SlackConfig } from "./config";
import {
  consume,
  findByThread,
  get,
  replace,
  store,
} from "./confirmation-store";
import type {
  ViewSubmissionPayload,
  ViewSubmissionResponse,
} from "./incident-modal";
import { getRegistryTool } from "./registry-runner";
import {
  linkAccountUrl,
  planRequiredMessage,
  requireSlackMember,
  type SlackActor,
  slackAgentAllowed,
} from "./require-slack-member";
import { toWorkspaceCtx } from "./service-adapter";
import { presentToolResult } from "./tool-result";
import { resolveWorkspace, type SlackWorkspace } from "./workspace-resolver";

const logger = getLogger(["api-server", "slack", "draft-card"]);

export const DRAFT_EDIT_CALLBACK = "draft_edit";

/** The fields a draft's card can edit in Slack; the rest is edited in the dashboard. */
const EDITABLE = ["title", "message"] as const;
const TITLE_MAX = 256;
const MESSAGE_MAX = 3000;

// A second click on Publish loses to the first. Its card already shows the
// result, so the loser leaves it alone.
const JUST_PUBLISHED_MS = 30_000;

export interface DraftCardClick {
  user: { id: string; team_id?: string };
  team?: { id: string };
  channel: { id: string };
  message: { ts: string; thread_ts?: string };
  trigger_id?: string;
}

/** The registry tool over a draftable verb: what a published draft is shown as. */
function toolForVerb(verb: string): AnyAgentTool | undefined {
  return (Object.values(agentTools) as AnyAgentTool[]).find(
    (t) => t.draft?.verb === verb,
  );
}

type Gate = {
  resolved: SlackWorkspace & { botToken: string };
  slack: WebClient;
  actor: SlackActor;
  teamId: string;
};

/**
 * Any linked member of the workspace may act on a draft's card: the person who
 * started the conversation has no special claim on it. Everyone else is told
 * why, where only they can see it.
 */
async function gate(
  click: DraftCardClick,
  config: SlackConfig,
): Promise<Gate | null> {
  const teamId = click.team?.id ?? click.user.team_id;
  if (!teamId) return null;
  const resolved = await resolveWorkspace(teamId);
  if (!resolved?.botToken) return null;
  const slack = new WebClient(resolved.botToken);
  const tell = (message: { text: string; blocks?: Block[] }) =>
    slack.chat.postEphemeral({
      channel: click.channel.id,
      user: click.user.id,
      text: message.text,
      ...(message.blocks ? { blocks: message.blocks } : {}),
    });

  if (!slackAgentAllowed(resolved.workspace)) {
    await tell(planRequiredMessage(config));
    return null;
  }
  const actor = await requireSlackMember({
    workspace: resolved.workspace,
    teamId,
    slackUserId: click.user.id,
    slack,
  });
  if (!actor) {
    const url = await linkAccountUrl(config, {
      workspaceId: resolved.workspace.id,
      teamId,
      slackUserId: click.user.id,
    });
    await tell({
      text: LINK_ACCOUNT_TEXT,
      blocks: buildLinkAccountBlocks(url),
    });
    return null;
  }
  return {
    resolved: { ...resolved, botToken: resolved.botToken },
    slack,
    actor,
    teamId,
  };
}

/** What the card says once the draft is no longer waiting. */
function closedText(draft: DraftView): string | undefined {
  if (draft.status === "published") {
    return ":white_check_mark: This draft was published.";
  }
  if (draft.status === "discarded") {
    return ":no_entry_sign: This draft was discarded.";
  }
  if (draft.expired) {
    return `:hourglass: This draft expired and can no longer be published. <${draftUrl(draft.id)}|Extend it in the dashboard> to publish it.`;
  }
  return undefined;
}

/**
 * A click that the services refused. The draft may have been published,
 * discarded or left to expire somewhere else: the card then says so and loses
 * its buttons. Otherwise the draft is still waiting, and the person is told
 * what stopped them.
 */
async function reconcile(args: {
  error: ServiceError;
  ctx: ServiceContext;
  slack: WebClient;
  click: DraftCardClick;
  draftId: number;
}): Promise<void> {
  const { ctx, slack, click, draftId } = args;
  const channel = click.channel.id;
  let current: DraftView | undefined;
  try {
    current = await getDraft({ ctx, input: { id: draftId } });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
  }
  if (!current) {
    await slack.chat.update({
      channel,
      ts: click.message.ts,
      text: ":x: This draft no longer exists.",
      blocks: [],
    });
    return;
  }
  const closed = closedText(current);
  if (closed) {
    const justPublished =
      current.status === "published" &&
      current.publishedAt !== null &&
      Date.now() - current.publishedAt.getTime() < JUST_PUBLISHED_MS;
    if (justPublished) return;
    await slack.chat.update({
      channel,
      ts: click.message.ts,
      text: closed,
      blocks: [],
    });
    return;
  }
  await slack.chat.postEphemeral({
    channel,
    user: click.user.id,
    text: `:x: ${args.error.message} <${draftUrl(draftId)}|Open the draft in the dashboard>.`,
  });
}

/** Publish or discard a draft from its card. Runs in the background, after the ack. */
export async function processDraftCardClick(
  parsed: ParsedDraftCardAction,
  click: DraftCardClick,
  config: SlackConfig,
): Promise<void> {
  const checked = await gate(click, config);
  if (!checked) return;
  const { resolved, slack, actor, teamId } = checked;
  const channelId = click.channel.id;
  const messageTs = click.message.ts;

  // What the card showed, when it is still stored. The draft row is what gets
  // published either way.
  const pending = await get(parsed.pendingId);
  if (pending && pending.workspaceId !== resolved.workspace.id) {
    await slack.chat.update({
      channel: channelId,
      ts: messageTs,
      text: ":x: This draft belongs to a different workspace.",
      blocks: [],
    });
    return;
  }

  // A click is a person's: no agent marker, so it may publish.
  const ctx = await toWorkspaceCtx({
    workspaceId: resolved.workspace.id,
    actor,
    slack,
    channelId,
    messageTs,
  });

  try {
    if (parsed.kind === "discard") {
      await discardDraft({ ctx, input: { id: parsed.draftId } });
      await consume(parsed.pendingId);
      await slack.chat.update({
        channel: channelId,
        ts: messageTs,
        text: `:no_entry_sign: Draft discarded by <@${click.user.id}>.`,
        blocks: [],
      });
      return;
    }

    const current = await getDraft({ ctx, input: { id: parsed.draftId } });
    const tool =
      (pending ? getRegistryTool(pending.payload.toolName) : undefined) ??
      toolForVerb(current.verb);
    if (!tool?.draft) {
      throw new Error(`slack: no tool publishes a draft of ${current.verb}`);
    }
    // The click approves what the card showed. A draft edited since, by an
    // agent turn, the dashboard or a credential, is shown first.
    const live = current.status === "pending" && !current.expired;
    if (live && pending?.payload.draftVersion !== current.version) {
      await showCurrentVersion({
        click,
        pending,
        current,
        tool,
        slack,
        workspaceId: resolved.workspace.id,
        teamId,
      });
      return;
    }
    const takesNotify = tool.approval?.extraFlags?.[0]?.id === "notify";
    const published = await publishDraft({
      ctx,
      input: {
        id: parsed.draftId,
        // The button is the publisher's notify choice.
        notify: takesNotify ? parsed.kind === "notify" : undefined,
        // checked again in the publish transaction
        version: pending?.payload.draftVersion,
      },
    });
    // Published. What follows only reports it: a failure here must not read
    // as "try again", which would be a second publish of a settled draft.
    try {
      // The next draft of the same kind in this thread gets a card of its own.
      await consume(parsed.pendingId);
      const output = await tool.draft.published({
        ctx,
        result: published.result,
        notified: published.notified,
      });
      await presentToolResult({
        tool,
        ctx,
        input: pending?.payload.input ?? published.draft.input,
        output,
        notified: published.notified,
        slack,
        config,
        teamId,
        channelId,
        messageTs,
        threadTs: pending?.threadTs ?? click.message.thread_ts,
      });
    } catch (error) {
      logger.error("slack draft published, card not updated", {
        error,
        draftId: parsed.draftId,
      });
      await slack.chat
        .update({
          channel: channelId,
          ts: messageTs,
          text: `:white_check_mark: Published by <@${click.user.id}>.`,
          blocks: [],
        })
        .catch(() => undefined);
    }
  } catch (error) {
    if (!(error instanceof ServiceError)) {
      logger.error("slack draft card click failed", {
        error,
        draftId: parsed.draftId,
        kind: parsed.kind,
      });
      await slack.chat.postEphemeral({
        channel: channelId,
        user: click.user.id,
        text: ":x: Something went wrong. Please try again.",
      });
      return;
    }
    await reconcile({ error, ctx, slack, click, draftId: parsed.draftId });
  }
}

// `notify` is the button's choice, not the stored suggestion.
const SHOWN_AS_TEXT = new Set(["title", "message", "notify"]);
// Slack refuses a section over 3000 characters, and a refused redraw can never be approved.
const CARD_TEXT_MAX = 2600;

/** Every other stored field, one per line: what Publish sends. */
function fieldLines(input: Record<string, unknown>): string {
  return Object.entries(input)
    .filter(([key, value]) => !SHOWN_AS_TEXT.has(key) && value != null)
    .map(([key, value]) => {
      const label = key.replace(/([A-Z])/g, " $1").toLowerCase();
      const shown =
        typeof value === "object" ? JSON.stringify(value) : String(value);
      return `${label}: ${shown}`;
    })
    .join("\n");
}

const CUT = "… (cut here: read the rest in the dashboard before publishing)";

/** The message and the field lines. Whatever is cut says so: nothing is publishable unseen. */
function cardText(current: DraftView, title: string): string {
  const all = fieldLines(current.input);
  const fields =
    all.length > CARD_TEXT_MAX / 2
      ? `${all.slice(0, CARD_TEXT_MAX / 2)}${CUT}`
      : all;
  const room = CARD_TEXT_MAX - title.length - fields.length;
  const text = current.summary?.text ?? "";
  const shown =
    text.length > room ? `${text.slice(0, Math.max(room, 0))}${CUT}` : text;
  return [shown, fields].filter(Boolean).join("\n\n");
}

/** Draws a card from the draft row itself, so it shows all that Publish sends. */
async function drawFromRow(args: {
  slack: WebClient;
  channelId: string;
  messageTs: string;
  pendingId: string;
  current: DraftView;
  tool: AnyAgentTool | undefined;
}): Promise<void> {
  const { current } = args;
  const title = current.summary?.title ?? "Draft";
  await args.slack.chat.update({
    channel: args.channelId,
    ts: args.messageTs,
    text: title,
    blocks: buildPlainDraftBlocks({
      pendingId: args.pendingId,
      title,
      text: cardText(current, title),
      draft: {
        id: current.id,
        url: draftUrl(current.id),
        expiresAt: current.expiresAt,
      },
      flag: args.tool?.approval?.extraFlags?.[0],
    }),
  });
}

const cardPayload = (tool: AnyAgentTool, current: DraftView) => ({
  toolName: tool.name,
  input: current.input,
  draftId: current.id,
  draftVersion: current.version,
});

/** Redraws the card from the draft row and asks for the click again. */
async function showCurrentVersion(args: {
  click: DraftCardClick;
  pending: Awaited<ReturnType<typeof get>>;
  current: DraftView;
  tool: AnyAgentTool;
  slack: WebClient;
  workspaceId: number;
  teamId: string;
}): Promise<void> {
  const { click, pending, current, tool, slack } = args;
  const payload = cardPayload(tool, current);
  // The version is recorded only once Slack shows it: a failed redraw leaves
  // the old card unapproved for the new content.
  const pendingId =
    pending?.id ??
    (await store({
      workspaceId: args.workspaceId,
      teamId: args.teamId,
      channelId: click.channel.id,
      threadTs: click.message.thread_ts ?? click.message.ts,
      messageTs: click.message.ts,
      userId: click.user.id,
      payload: { ...payload, draftVersion: undefined },
    }));
  await drawFromRow({
    slack,
    channelId: click.channel.id,
    messageTs: click.message.ts,
    pendingId,
    current,
    tool,
  });
  await replace(pendingId, payload);
  await slack.chat.postEphemeral({
    channel: click.channel.id,
    user: click.user.id,
    text: ":warning: This draft changed after its card was drawn, so nothing was published. The card now shows what the draft says: review it, then publish.",
  });
}

/**
 * After a turn edited a draft (`update_draft`): the thread's card for it shows
 * the edit, so the next Publish click approves what is on screen.
 */
export async function redrawThreadCard(args: {
  ctx: ServiceContext;
  slack: WebClient;
  threadTs: string;
  draftId: number;
}): Promise<boolean> {
  const current = await getDraft({
    ctx: args.ctx,
    input: { id: args.draftId },
  });
  const tool = toolForVerb(current.verb);
  if (!tool || current.status !== "pending") return false;
  const payload = cardPayload(tool, current);
  const pending = await findByThread(args.threadTs, payload);
  if (!pending || pending.payload.draftId !== current.id) return false;
  await drawFromRow({
    slack: args.slack,
    channelId: pending.channelId,
    messageTs: pending.messageTs,
    pendingId: pending.id,
    current,
    tool,
  });
  await replace(pending.id, payload);
  return true;
}

type EditMeta = {
  draftId: number;
  pendingId: string;
  channelId: string;
  messageTs: string;
  /** The draft's version when the form opened: saving over a later edit is refused. */
  version?: string;
};

function readEditMeta(raw: string | undefined): EditMeta | undefined {
  try {
    const meta = JSON.parse(raw ?? "") as Partial<EditMeta>;
    return typeof meta.draftId === "number" &&
      typeof meta.pendingId === "string" &&
      typeof meta.channelId === "string" &&
      typeof meta.messageTs === "string" &&
      (meta.version === undefined || typeof meta.version === "string")
      ? (meta as EditMeta)
      : undefined;
  } catch {
    return undefined;
  }
}

function buildEditModal(meta: EditMeta, draft: DraftView): ModalView | null {
  const blocks: ModalView["blocks"] = [];
  // A field too long for Slack's input is left out: saving a cut copy over
  // it would lose the rest.
  const { title, message } = draft.input;
  const tooLong =
    (typeof title === "string" && title.length > TITLE_MAX) ||
    (typeof message === "string" && message.length > MESSAGE_MAX);
  if (typeof title === "string" && title.length <= TITLE_MAX) {
    blocks.push({
      type: "input",
      block_id: "title",
      label: { type: "plain_text", text: "Title" },
      element: {
        type: "plain_text_input",
        action_id: "value",
        max_length: TITLE_MAX,
        initial_value: title,
      },
    });
  }
  if (typeof message === "string" && message.length <= MESSAGE_MAX) {
    blocks.push({
      type: "input",
      block_id: "message",
      label: { type: "plain_text", text: "Message" },
      element: {
        type: "plain_text_input",
        action_id: "value",
        multiline: true,
        max_length: MESSAGE_MAX,
        initial_value: message,
      },
    });
  }
  if (blocks.length === 0) return null;
  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `Nothing is public until the draft is published. ${tooLong ? "Its longer text and everything" : "Everything"} else about it is edited <${draftUrl(draft.id)}|in the dashboard>.`,
      },
    ],
  });
  return {
    type: "modal",
    callback_id: DRAFT_EDIT_CALLBACK,
    private_metadata: JSON.stringify(meta),
    title: { type: "plain_text", text: "Edit draft" },
    submit: { type: "plain_text", text: "Save draft" },
    close: { type: "plain_text", text: "Cancel" },
    blocks,
  };
}

/** Opens the Edit form. Awaited by the caller: `trigger_id` lives 3 seconds. */
export async function openDraftEditModal(
  parsed: ParsedDraftCardAction,
  click: DraftCardClick,
  config: SlackConfig,
): Promise<void> {
  if (!click.trigger_id) return;
  const checked = await gate(click, config);
  if (!checked) return;
  const { resolved, slack, actor } = checked;
  // No permalink: this only reads, and the lookup would eat into the 3 seconds.
  const ctx: ServiceContext = { workspace: resolved.workspace, actor };
  try {
    const draft = await getDraft({ ctx, input: { id: parsed.draftId } });
    const closed = closedText(draft);
    if (closed) {
      await slack.chat.update({
        channel: click.channel.id,
        ts: click.message.ts,
        text: closed,
        blocks: [],
      });
      return;
    }
    const view = buildEditModal(
      {
        draftId: parsed.draftId,
        pendingId: parsed.pendingId,
        channelId: click.channel.id,
        messageTs: click.message.ts,
        version: draft.version,
      },
      draft,
    );
    if (!view) {
      await slack.chat.postEphemeral({
        channel: click.channel.id,
        user: click.user.id,
        text: `This draft has no text to edit here. <${draftUrl(draft.id)}|Edit it in the dashboard>.`,
      });
      return;
    }
    await slack.views.open({ trigger_id: click.trigger_id, view });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    await reconcile({ error, ctx, slack, click, draftId: parsed.draftId });
  }
}

/** Saves the Edit form over the draft's stored input, then redraws its card. */
export async function submitDraftEdit(
  payload: ViewSubmissionPayload,
  config: SlackConfig,
): Promise<ViewSubmissionResponse> {
  const meta = readEditMeta(payload.view.private_metadata);
  const values = payload.view.state.values;
  const firstField = EDITABLE.find((field) => values[field]) ?? "message";
  const fail = (message: string): ViewSubmissionResponse => ({
    response_action: "errors",
    errors: { [firstField]: message },
  });
  if (!meta) return fail("This form is out of date. Open it again.");

  const click: DraftCardClick = {
    user: payload.user,
    team: payload.team,
    channel: { id: meta.channelId },
    message: { ts: meta.messageTs },
  };
  const checked = await gate(click, config);
  if (!checked) return fail("You can't edit this draft from Slack.");
  const { resolved, slack, actor } = checked;
  const ctx: ServiceContext = { workspace: resolved.workspace, actor };

  const edits: Record<string, string> = {};
  for (const field of EDITABLE) {
    const value = values[field]?.value?.value;
    if (typeof value === "string") edits[field] = value;
  }

  let saved: DraftView;
  try {
    const current = await getDraft({ ctx, input: { id: meta.draftId } });
    saved = await updateDraft({
      ctx,
      input: {
        id: meta.draftId,
        // what the form was filled from, not what the row holds by now
        version: meta.version,
        input: { ...current.input, ...edits },
      },
    });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    return fail(error.message);
  }

  await redrawCard({ meta, saved, slack }).catch((error) =>
    logger.warn("slack draft card not redrawn after an edit", {
      error,
      draftId: meta.draftId,
    }),
  );
  return null;
}

/** After the Edit form: the card is drawn from the saved row, not from what it showed before. */
async function redrawCard(args: {
  meta: EditMeta;
  saved: DraftView;
  slack: WebClient;
}): Promise<void> {
  const { meta, saved, slack } = args;
  const pending = await get(meta.pendingId);
  const tool = toolForVerb(saved.verb);
  await drawFromRow({
    slack,
    channelId: meta.channelId,
    messageTs: meta.messageTs,
    pendingId: meta.pendingId,
    current: saved,
    tool,
  });
  if (pending) {
    await replace(meta.pendingId, {
      ...pending.payload,
      input: saved.input,
      draftVersion: saved.version,
    });
  }
}
