import crypto from "node:crypto";

import { db, eq, inArray } from "@openstatus/db";
import {
  outbox,
  page,
  selectWorkspaceSchema,
  slackUser,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { pageUpdateSubjectKey } from "@openstatus/services/page-update/kinds";
import { Hono } from "hono";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  type Mock,
  test,
} from "vitest";

import { settleBackgroundTasks } from "@/libs/background";
import { slackTestState } from "@/libs/test/doubles/slack-test-state";
import {
  TEST_SIGNING_SECRET as SIGNING_SECRET,
  withSlackConfig,
} from "@/libs/test/slack-config";

import type { SlackEnv } from "./config";
import { handleSlackInteraction } from "./interactions";
import { verifySlackSignature } from "./verify";

// The incident card's "Update status page" form with "Notify subscribers"
// ticked, on a workspace with the `subscriber-outbox` flag: the write carries
// `notify`, so exactly one fan-out row is written for the new update, nothing
// is dispatched inline, and the posted summary says subscribers were notified.

const subscriptionSpies = (globalThis as Record<string, unknown>)
  .__subscriptionSpies as { dispatchStatusReportUpdate: Mock };

// The flag is read from the env at call time; it is on for this whole file.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "subscriber-outbox";

const TEST_PREFIX = "slack-card-outbox-test";
const TEAM_ID = `T_${crypto.randomUUID().slice(0, 8)}`;

let workspace: ReturnType<typeof selectWorkspaceSchema.parse>;
let email: string;
let pageId: number;
const subjects: string[] = [];

const app = withSlackConfig(new Hono<SlackEnv>());
app.post("/slack/interactions", verifySlackSignature, handleSlackInteraction);

async function submit(values: Record<string, unknown>) {
  const body = `payload=${encodeURIComponent(
    JSON.stringify({
      type: "view_submission",
      team: { id: TEAM_ID },
      user: { id: "U_OUTBOX" },
      view: {
        callback_id: "incident_card_status_page",
        private_metadata: JSON.stringify({ channelId: "C_OUTBOX" }),
        state: { values },
      },
    }),
  )}`;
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

beforeAll(async () => {
  const fixture = await createTestWorkspace();
  workspace = selectWorkspaceSchema.parse(fixture.workspace);
  email = fixture.user.email ?? "";
  const row = await db
    .insert(page)
    .values({
      workspaceId: workspace.id,
      title: `${TEST_PREFIX}-page`,
      description: "test page",
      slug: `${TEST_PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
      customDomain: "",
    })
    .returning()
    .get();
  pageId = row.id;
});

afterAll(async () => {
  if (subjects.length > 0) {
    await db.delete(outbox).where(inArray(outbox.subjectKey, subjects));
  }
  await db.delete(slackUser).where(eq(slackUser.workspaceId, workspace.id));
  // cascades to the report and its updates
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

beforeEach(() => {
  slackTestState.calls = [];
  slackTestState.usersInfoImpl = () =>
    Promise.resolve({ ok: true, user: { profile: { email } } });
  slackTestState.resolveWorkspace = (teamId: string) =>
    teamId === TEAM_ID
      ? Promise.resolve({
          botToken: "xoxb-outbox",
          workspace: {
            ...workspace,
            limits: { ...workspace.limits, "slack-agent": true },
          },
        })
      : Promise.resolve(null);
  subscriptionSpies.dispatchStatusReportUpdate.mockClear();
});

describe("incident card status page form with the flag on", () => {
  test("publishing with notify writes one fan-out row, sends nothing inline and says notified", async () => {
    const res = await submit({
      page: {
        incident_card_page: { selected_option: { value: String(pageId) } },
      },
      title: { value: { value: `${TEST_PREFIX}-report` } },
      status: { value: { selected_option: { value: "investigating" } } },
      message: { value: { value: "We are looking into it." } },
      notify: {
        value: { selected_options: [{ value: "notify" }] },
      },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");

    const report = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.pageId, pageId))
      .get();
    if (!report) throw new Error("report not created");
    const [update] = await db
      .select()
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, report.id))
      .all();
    if (!update) throw new Error("update not created");
    const subjectKey = pageUpdateSubjectKey(
      "status_report_update",
      update.id,
      update.createdAt,
    );
    subjects.push(subjectKey);

    const rows = await db
      .select()
      .from(outbox)
      .where(eq(outbox.subjectKey, subjectKey))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "page_update.fanout",
      dedupKey: subjectKey,
      workspaceId: workspace.id,
    });
    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();

    const posted = slackTestState.calls.find(
      (c) => c.method === "postMessage" && c.args.channel === "C_OUTBOX",
    );
    expect(String(posted?.args.text)).toContain("subscribers notified");
  });
});
