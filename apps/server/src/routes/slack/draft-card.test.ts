import crypto from "node:crypto";

import { db, eq, inArray } from "@openstatus/db";
import {
  draft,
  maintenance,
  selectWorkspaceSchema,
  statusReport,
  statusReportUpdate,
  workspace as workspaceTable,
} from "@openstatus/db/src/schema";
import type { ServiceContext } from "@openstatus/services";
import { agentTools } from "@openstatus/services/agent-tools";
import { discardDraft, updateDraft } from "@openstatus/services/draft";
import { Hono } from "hono";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { settleBackgroundTasks } from "@/libs/background";
import { slackTestState } from "@/libs/test/doubles/slack-test-state";
import {
  TEST_SIGNING_SECRET as SIGNING_SECRET,
  withSlackConfig,
} from "@/libs/test/slack-config";

import { draftCardActionId, parseDraftCardActionId } from "./blocks";
import type { SlackEnv } from "./config";
import { handleSlackEvent } from "./handler";
import { handleSlackInteraction } from "./interactions";
import {
  buildTool,
  isSlackToolDraft,
  type SlackToolDraft,
} from "./registry-runner";
import { verifySlackSignature } from "./verify";

const redisStore = (globalThis as Record<string, unknown>)
  .__testRedisStore as Map<string, string>;

const TITLE = "slack-draft-card-test";
const savedDraftIds: number[] = [];
const PENDING_ID = "pending-draft-1";

let turnCtx: ServiceContext;
let personCtx: ServiceContext;

beforeAll(async () => {
  const row = await db
    .select()
    .from(workspaceTable)
    .where(eq(workspaceTable.id, 1))
    .get();
  const workspace = selectWorkspaceSchema.parse(row);
  const actor = {
    type: "slack" as const,
    teamId: "T_KNOWN",
    slackUserId: "U_OWNER",
    userId: 1,
  };
  personCtx = { workspace, actor };
  // what `runAgent` builds: every tool call in a turn is the model's
  turnCtx = { workspace, actor, via: "agent" };
});

beforeEach(() => {
  slackTestState.calls = [];
  // The seeded member of workspace 1, whoever clicks.
  slackTestState.usersInfoImpl = () =>
    Promise.resolve({
      ok: true,
      user: { profile: { email: "ping@openstatus.dev" } },
    });
  slackTestState.resolveWorkspace = (teamId: string) =>
    teamId === "T_KNOWN"
      ? Promise.resolve({
          botToken: "xoxb-fallback",
          workspace: { id: 1, limits: { "slack-agent": true } },
        })
      : Promise.resolve(null);
  redisStore.clear();
});

afterEach(async () => {
  const reports = await db
    .select({ id: statusReport.id })
    .from(statusReport)
    .where(eq(statusReport.title, TITLE))
    .all();
  const ids = reports.map((r) => r.id);
  if (ids.length > 0) {
    await db
      .delete(statusReportUpdate)
      .where(inArray(statusReportUpdate.statusReportId, ids));
    await db.delete(statusReport).where(inArray(statusReport.id, ids));
  }
  // only the drafts this suite saved: the workspace is shared
  if (savedDraftIds.length > 0) {
    await db.delete(draft).where(inArray(draft.id, savedDraftIds));
    savedDraftIds.length = 0;
  }
});

const app = (() => {
  const hono = withSlackConfig(new Hono<SlackEnv>());
  hono.post("/slack/events", verifySlackSignature, handleSlackEvent);
  hono.post(
    "/slack/interactions",
    verifySlackSignature,
    handleSlackInteraction,
  );
  return hono;
})();

async function signAndPost(payload: Record<string, unknown>) {
  const body = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(`v0:${timestamp}:${body}`)
    .digest("hex");
  const res = await app.request("/slack/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "x-slack-request-timestamp": String(timestamp),
      "x-slack-signature": `v0=${sig}`,
    },
    body,
  });
  await settleBackgroundTasks();
  return res;
}

async function postEvent(text: string, threadTs?: string): Promise<string> {
  const ts = `${Date.now()}.77`;
  const body = JSON.stringify({
    type: "event_callback",
    team_id: "T_KNOWN",
    event_id: `evt_draft_card_${crypto.randomUUID()}`,
    event: {
      type: "app_mention",
      text,
      user: "U1",
      channel: "C1",
      ts,
      ...(threadTs ? { thread_ts: threadTs } : {}),
    },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(`v0:${timestamp}:${body}`)
    .digest("hex");
  await app.request("/slack/events", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-slack-request-timestamp": String(timestamp),
      "x-slack-signature": `v0=${sig}`,
    },
    body,
  });
  await settleBackgroundTasks();
  return ts;
}

/** What a tool call in a turn does: saves the row and tells the handler. */
async function saveInTurn(
  toolName: "create_status_report" | "create_maintenance",
  input: Record<string, unknown>,
  onDraftSaved?: (id: number) => void,
): Promise<SlackToolDraft & { draftId: number }> {
  const tool = buildTool(agentTools[toolName], turnCtx, onDraftSaved);
  const result = await tool.execute?.(input, {
    toolCallId: "call-1",
    messages: [],
    context: {},
  });
  if (!isSlackToolDraft(result) || result.draftId === undefined) {
    throw new Error("expected a drafted card");
  }
  savedDraftIds.push(result.draftId);
  return { ...result, draftId: result.draftId };
}

const turnResult = (drafts: SlackToolDraft[], aborted = false) => ({
  text: "",
  toolResults: drafts.map((result) => ({ toolName: result.toolName, result })),
  finishReason: aborted ? "abort" : "stop",
  stepCount: 1,
  hitStepLimit: false,
  aborted,
});

const reportInput = {
  title: TITLE,
  status: "investigating",
  message: "We are looking into it.",
  pageId: 1,
  pageComponentIds: [],
};

/** The model calls the tool in a turn; the handler stores what the card shows. */
async function draftInTurn(): Promise<SlackToolDraft & { draftId: number }> {
  const tool = buildTool(agentTools.create_status_report, turnCtx);
  const result = await tool.execute?.(reportInput, {
    toolCallId: "call-1",
    messages: [],
    context: {},
  });
  if (!isSlackToolDraft(result) || result.draftId === undefined) {
    throw new Error("expected a drafted card");
  }
  redisStore.set(
    `slack:action:${PENDING_ID}`,
    JSON.stringify({
      id: PENDING_ID,
      workspaceId: 1,
      teamId: "T_KNOWN",
      channelId: "C1",
      threadTs: "1.1",
      messageTs: "1.2",
      userId: "U_OWNER",
      createdAt: Date.now(),
      payload: {
        toolName: result.toolName,
        input: result.input,
        draftId: result.draftId,
        draftVersion: result.draftVersion,
      },
    }),
  );
  savedDraftIds.push(result.draftId);
  return { ...result, draftId: result.draftId };
}

/** Stores what the handler stores for a card of its own. */
function cardFor(
  result: SlackToolDraft & { draftId: number },
  pendingId: string,
  messageTs: string,
) {
  redisStore.set(
    `slack:action:${pendingId}`,
    JSON.stringify({
      id: pendingId,
      workspaceId: 1,
      teamId: "T_KNOWN",
      channelId: "C1",
      threadTs: "1.1",
      messageTs,
      userId: "U_OWNER",
      createdAt: Date.now(),
      payload: {
        toolName: result.toolName,
        input: result.input,
        draftId: result.draftId,
        draftVersion: result.draftVersion,
      },
    }),
  );
}

function click(
  kind: "publish" | "notify" | "edit" | "discard",
  draftId: number,
  user = "U_SOMEONE_ELSE",
  pendingId = PENDING_ID,
  messageTs = "1.2",
) {
  return signAndPost({
    type: "block_actions",
    trigger_id: "trig-draft",
    user: { id: user },
    channel: { id: "C1" },
    message: { ts: messageTs, thread_ts: "1.1" },
    team: { id: "T_KNOWN" },
    actions: [{ action_id: draftCardActionId(kind, draftId, pendingId) }],
  });
}

const draftRow = (id: number) =>
  db.select().from(draft).where(eq(draft.id, id)).get();
const reports = () =>
  db.select().from(statusReport).where(eq(statusReport.title, TITLE)).all();
const cardUpdate = () =>
  slackTestState.calls.find(
    (c) => c.method === "update" && c.args.ts === "1.2",
  );

describe("drafts a turn saves", () => {
  beforeEach(() => {
    slackTestState.resolveWorkspace = (teamId: string) =>
      teamId === "T_KNOWN"
        ? Promise.resolve({
            workspace: turnCtx.workspace,
            botToken: "xoxb-test",
            botUserId: "UBOT",
          })
        : Promise.resolve(null);
    slackTestState.repliesImpl = () =>
      Promise.resolve({
        messages: [{ user: "U1", text: "draft it", ts: "1.1" }],
      });
  });
  afterEach(() => {
    slackTestState.runAgentOverride = null;
  });

  test("the model's second draft of the same thing replaces its first", async () => {
    let first = 0;
    let second = 0;
    slackTestState.runAgentOverride = async (options) => {
      const { onDraftSaved } = options as {
        onDraftSaved: (id: number) => void;
      };
      const a = await saveInTurn(
        "create_status_report",
        reportInput,
        onDraftSaved,
      );
      const b = await saveInTurn(
        "create_status_report",
        { ...reportInput, message: "Second thoughts." },
        onDraftSaved,
      );
      first = a.draftId;
      second = b.draftId;
      return turnResult([a, b]);
    };
    await postEvent("<@UBOT> draft a report");

    expect((await draftRow(first))?.status).toBe("discarded");
    expect((await draftRow(second))?.status).toBe("pending");
  });

  test("update_draft in a turn redraws the draft's card, which then publishes in one click", async () => {
    let saved: (SlackToolDraft & { draftId: number }) | undefined;
    slackTestState.runAgentOverride = async (options) => {
      const { onDraftSaved } = options as {
        onDraftSaved: (id: number) => void;
      };
      saved = await saveInTurn(
        "create_status_report",
        reportInput,
        onDraftSaved,
      );
      return turnResult([saved]);
    };
    const threadTs = await postEvent("<@UBOT> draft a report");
    const id = saved?.draftId ?? 0;

    // the next turn rewrites the draft; update_draft has no card of its own
    slackTestState.calls = [];
    slackTestState.runAgentOverride = async () => {
      const tool = buildTool(agentTools.update_draft, turnCtx);
      const result = await tool.execute?.(
        {
          draftId: id,
          input: {
            ...(await draftRow(id))?.input,
            message: "Rewritten by the agent.",
          },
        },
        { toolCallId: "call-3", messages: [], context: {} },
      );
      return {
        ...turnResult([]),
        text: "Updated the draft.",
        toolResults: [{ toolName: "update_draft", result }],
      };
    };
    await postEvent("<@UBOT> say it differently", threadTs);

    const redrawn = slackTestState.calls.find(
      (c) =>
        c.method === "update" &&
        JSON.stringify(c.args.blocks ?? "").includes("Rewritten by the agent."),
    );
    expect(redrawn).toBeDefined();
    const blocks = redrawn?.args.blocks as {
      type: string;
      elements?: { action_id: string }[];
    }[];
    const publishId = blocks
      .flatMap((b) => b.elements ?? [])
      .map((e) => e.action_id)
      .find((actionId) => parseDraftCardActionId(actionId)?.kind === "publish");
    const parsed = parseDraftCardActionId(publishId ?? "");
    await click(
      "publish",
      id,
      "U_SOMEONE_ELSE",
      parsed?.pendingId,
      redrawn?.args.ts as string,
    );
    expect((await draftRow(id))?.status).toBe("published");
  });

  test("a stopped turn leaves no draft behind, even one saved after the stop", async () => {
    let early = 0;
    let late: Promise<{ draftId: number }> | undefined;
    slackTestState.runAgentOverride = async (options) => {
      const { onDraftSaved } = options as {
        onDraftSaved: (id: number) => void;
      };
      early = (
        await saveInTurn("create_status_report", reportInput, onDraftSaved)
      ).draftId;
      // a tool call still running when the turn is given up
      late = new Promise((resolve) =>
        setTimeout(
          () =>
            resolve(
              saveInTurn("create_status_report", reportInput, onDraftSaved),
            ),
          20,
        ),
      );
      return turnResult([], true);
    };
    await postEvent("<@UBOT> draft a report");
    const lateId = (await late)?.draftId ?? 0;
    await settleBackgroundTasks();
    await vi.waitFor(async () =>
      expect((await draftRow(lateId))?.status).toBe("discarded"),
    );
    expect((await draftRow(early))?.status).toBe("discarded");
  });
});

describe("draft card action ids", () => {
  test("round-trip the draft and the pending action, whatever the pending id holds", () => {
    const id = draftCardActionId("notify", 42, "a_b-c_d");
    expect(parseDraftCardActionId(id)).toEqual({
      kind: "notify",
      draftId: 42,
      pendingId: "a_b-c_d",
    });
    expect(parseDraftCardActionId("approve_pending-123")).toBeUndefined();
  });
});

describe("a draftable tool in an agent turn", () => {
  test("stores a draft and publishes nothing", async () => {
    const drafted = await draftInTurn();
    expect(await reports()).toHaveLength(0);
    const row = await draftRow(drafted.draftId);
    expect(row).toMatchObject({
      verb: "statusReport.create",
      status: "pending",
      draftedBy: "agent",
    });
    // notify is the publisher's choice, never the model's
    expect(row?.input).toMatchObject({ title: TITLE, notify: false });
  });
});

describe("draft card clicks", () => {
  test("any linked member publishes, not only who started the conversation", async () => {
    const drafted = await draftInTurn();
    await click("publish", drafted.draftId, "U_SOMEONE_ELSE");

    const [report] = await reports();
    expect(report).toBeDefined();
    const row = await draftRow(drafted.draftId);
    expect(row).toMatchObject({
      status: "published",
      resultType: "status_report",
      resultId: report.id,
    });
    const update = cardUpdate();
    expect(update?.args.text as string).toContain(TITLE);
    // the same next steps an approved card gets
    expect(JSON.stringify(update?.args.blocks)).toContain("Post update");
    // the thread's card pointer is gone: the next draft gets a new card
    expect(redisStore.has(`slack:action:${PENDING_ID}`)).toBe(false);
  });

  test("a draft edited after its card was drawn is shown first, then published", async () => {
    const saved = await draftInTurn();
    // an agent turn, the dashboard or a credential: no card changes
    await updateDraft({
      ctx: personCtx,
      input: {
        id: saved.draftId,
        input: {
          ...(await draftRow(saved.draftId))?.input,
          message: "Rewritten after the card.",
        },
      },
    });

    await click("publish", saved.draftId);
    expect(await reports()).toHaveLength(0);
    expect((await draftRow(saved.draftId))?.status).toBe("pending");
    expect(JSON.stringify(cardUpdate()?.args.blocks)).toContain(
      "Rewritten after the card.",
    );
    expect(
      slackTestState.calls.find((c) => c.method === "postEphemeral")?.args
        .text as string,
    ).toContain("changed after its card was drawn");

    // the card now shows that version: the next click approves it
    slackTestState.calls = [];
    await click("publish", saved.draftId);
    expect((await draftRow(saved.draftId))?.status).toBe("published");
    expect(await reports()).toHaveLength(1);
  });

  test("a maintenance card publishes on the first click", async () => {
    const saved = await saveInTurn("create_maintenance", {
      title: TITLE,
      message: "Database upgrade.",
      from: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      to: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      pageId: 1,
      pageComponentIds: [],
    });
    cardFor(saved, PENDING_ID, "1.2");
    await click("publish", saved.draftId);
    const row = await draftRow(saved.draftId);
    expect(row?.status).toBe("published");
    await db.delete(maintenance).where(eq(maintenance.id, row?.resultId ?? 0));
  });

  test("a redrawn card shows every changed field, not only the text", async () => {
    const saved = await draftInTurn();
    // the dashboard changes the status and leaves title and message alone
    await updateDraft({
      ctx: personCtx,
      input: {
        id: saved.draftId,
        input: {
          ...(await draftRow(saved.draftId))?.input,
          status: "identified",
        },
      },
    });
    await click("publish", saved.draftId);
    expect((await draftRow(saved.draftId))?.status).toBe("pending");
    expect(JSON.stringify(cardUpdate()?.args.blocks)).toContain(
      "status: identified",
    );
  });

  test("a redrawn card of a long draft stays within Slack's section limit", async () => {
    const saved = await draftInTurn();
    await updateDraft({
      ctx: personCtx,
      input: {
        id: saved.draftId,
        input: {
          ...(await draftRow(saved.draftId))?.input,
          message: "x".repeat(9000),
        },
      },
    });
    await click("publish", saved.draftId);
    const blocks = cardUpdate()?.args.blocks as {
      type: string;
      text?: { text: string };
    }[];
    const section = blocks.find((b) => b.type === "section")?.text?.text ?? "";
    expect(section.length).toBeLessThanOrEqual(3000);
    expect(section).toContain("read the rest in the dashboard");
    expect(section).toContain("status: investigating");
  });

  test("a card Slack refuses after the publish does not ask for a retry", async () => {
    const saved = await draftInTurn();
    slackTestState.updateOverride = () =>
      Promise.reject(new Error("slack is down"));
    await click("publish", saved.draftId);
    slackTestState.updateOverride = null;
    expect((await draftRow(saved.draftId))?.status).toBe("published");
    expect(
      slackTestState.calls.find((c) => c.method === "postEphemeral"),
    ).toBeUndefined();
  });

  test("a redraw Slack refused leaves the new version unapproved", async () => {
    const saved = await draftInTurn();
    await updateDraft({
      ctx: personCtx,
      input: {
        id: saved.draftId,
        input: {
          ...(await draftRow(saved.draftId))?.input,
          message: "Never shown.",
        },
      },
    });
    slackTestState.updateOverride = () =>
      Promise.reject(new Error("slack is down"));
    await click("publish", saved.draftId);
    slackTestState.updateOverride = null;
    expect((await draftRow(saved.draftId))?.status).toBe("pending");

    // the card still shows the old text: the next click redraws, not publishes
    await click("publish", saved.draftId);
    expect((await draftRow(saved.draftId))?.status).toBe("pending");
    expect(JSON.stringify(cardUpdate()?.args.blocks)).toContain("Never shown.");
    await click("publish", saved.draftId);
    expect((await draftRow(saved.draftId))?.status).toBe("published");
  });

  test("Publish & notify is the publisher's notify choice", async () => {
    const drafted = await draftInTurn();
    await click("notify", drafted.draftId);
    const row = await draftRow(drafted.draftId);
    expect(row?.status).toBe("published");
    expect(row?.input).toMatchObject({ notify: true });
  });

  test("Discard closes the draft and the card", async () => {
    const drafted = await draftInTurn();
    await click("discard", drafted.draftId);
    expect((await draftRow(drafted.draftId))?.status).toBe("discarded");
    expect(await reports()).toHaveLength(0);
    expect(cardUpdate()?.args.text as string).toContain("discarded by");
    expect(cardUpdate()?.args.blocks).toEqual([]);
  });

  test("a draft discarded elsewhere cannot be published, and the card says so", async () => {
    const drafted = await draftInTurn();
    await discardDraft({ ctx: personCtx, input: { id: drafted.draftId } });
    await click("publish", drafted.draftId);
    expect(await reports()).toHaveLength(0);
    expect(cardUpdate()?.args.text as string).toContain("was discarded");
    expect(cardUpdate()?.args.blocks).toEqual([]);
  });

  test("someone without a linked account is asked to link, and nothing changes", async () => {
    slackTestState.usersInfoImpl = () =>
      Promise.resolve({
        ok: true,
        user: { profile: { email: "stranger@example.com" } },
      });
    const drafted = await draftInTurn();
    await click("publish", drafted.draftId, "U_STRANGER");
    expect((await draftRow(drafted.draftId))?.status).toBe("pending");
    expect(
      slackTestState.calls.find((c) => c.method === "postEphemeral"),
    ).toBeDefined();
    expect(cardUpdate()).toBeUndefined();
  });
});

describe("editing a draft from its card", () => {
  test("Edit opens a form with the draft's title and message", async () => {
    const drafted = await draftInTurn();
    await click("edit", drafted.draftId);
    const open = slackTestState.calls.find((c) => c.method === "views.open");
    const view = open?.args.view as {
      callback_id: string;
      blocks: { block_id?: string; element?: { initial_value?: string } }[];
    };
    expect(view.callback_id).toBe("draft_edit");
    expect(
      view.blocks.find((b) => b.block_id === "title")?.element?.initial_value,
    ).toBe(TITLE);
    expect(
      view.blocks.find((b) => b.block_id === "message")?.element?.initial_value,
    ).toBe(reportInput.message);
  });

  test("Edit leaves out a text too long for the form, so saving cannot cut it", async () => {
    const saved = await draftInTurn();
    const long = "x".repeat(3500);
    await updateDraft({
      ctx: personCtx,
      input: {
        id: saved.draftId,
        input: { ...(await draftRow(saved.draftId))?.input, message: long },
      },
    });
    await click("edit", saved.draftId);
    const open = slackTestState.calls.find((c) => c.method === "views.open");
    const view = open?.args.view as { blocks: { block_id?: string }[] };
    expect(view.blocks.map((b) => b.block_id).filter(Boolean)).toEqual([
      "title",
    ]);

    await signAndPost({
      type: "view_submission",
      team: { id: "T_KNOWN" },
      user: { id: "U_SOMEONE_ELSE" },
      view: {
        callback_id: "draft_edit",
        private_metadata: JSON.stringify({
          draftId: saved.draftId,
          pendingId: PENDING_ID,
          channelId: "C1",
          messageTs: "1.2",
        }),
        state: { values: { title: { value: { value: TITLE } } } },
      },
    });
    expect((await draftRow(saved.draftId))?.input).toMatchObject({
      message: long,
    });
  });

  test("a form opened before an edit elsewhere cannot save over it", async () => {
    const drafted = await draftInTurn();
    await click("edit", drafted.draftId);
    const open = slackTestState.calls.find((c) => c.method === "views.open");
    const view = open?.args.view as { private_metadata: string };
    // the dashboard edits the draft while the form is open
    await updateDraft({
      ctx: personCtx,
      input: {
        id: drafted.draftId,
        input: {
          ...(await draftRow(drafted.draftId))?.input,
          message: "Edited in the dashboard.",
        },
      },
    });
    const res = await signAndPost({
      type: "view_submission",
      team: { id: "T_KNOWN" },
      user: { id: "U_SOMEONE_ELSE" },
      view: {
        callback_id: "draft_edit",
        private_metadata: view.private_metadata,
        state: {
          values: {
            title: { value: { value: TITLE } },
            message: { value: { value: "Typed in the stale form." } },
          },
        },
      },
    });
    expect(JSON.stringify(await res.json())).toContain("edited after");
    expect((await draftRow(drafted.draftId))?.input).toMatchObject({
      message: "Edited in the dashboard.",
    });
  });

  test("saving the form edits the stored draft and redraws the card", async () => {
    const drafted = await draftInTurn();
    const res = await signAndPost({
      type: "view_submission",
      team: { id: "T_KNOWN" },
      user: { id: "U_SOMEONE_ELSE" },
      view: {
        callback_id: "draft_edit",
        private_metadata: JSON.stringify({
          draftId: drafted.draftId,
          pendingId: PENDING_ID,
          channelId: "C1",
          messageTs: "1.2",
        }),
        state: {
          values: {
            title: { value: { value: TITLE } },
            message: { value: { value: "Edited by a reviewer." } },
          },
        },
      },
    });
    expect(res.status).toBe(200);
    const row = await draftRow(drafted.draftId);
    expect(row?.status).toBe("pending");
    expect(row?.input).toMatchObject({ message: "Edited by a reviewer." });
    const update = cardUpdate();
    expect(JSON.stringify(update?.args.blocks)).toContain(
      "Edited by a reviewer.",
    );
    // still a draft card: its buttons act on the same row
    expect(JSON.stringify(update?.args.blocks)).toContain(
      draftCardActionId("publish", drafted.draftId, PENDING_ID),
    );

    // and what gets published is the edit
    await click("publish", drafted.draftId);
    const [report] = await reports();
    const [first] = await db
      .select()
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, report.id))
      .all();
    expect(first.message).toBe("Edited by a reviewer.");
  });
});
