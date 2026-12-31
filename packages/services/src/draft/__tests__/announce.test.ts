import { db, eq } from "@openstatus/db";
import { incident, integration, page } from "@openstatus/db/src/schema";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { ForbiddenError } from "../../errors";
import { declareIncident, setIncidentStatus } from "../../incident";
import type { SlackClientFactory } from "../../incident/slack-flow";
import { announceDraftForReview } from "../announce";
import {
  addStatusReportUpdate,
  createMaintenance,
  createStatusReport,
} from "../registry";

const TEST_PREFIX = "svc-draft-announce";
const DASHBOARD = "https://app.test";

let userCtx: ServiceContext;
let agentCtx: ServiceContext;
let readCtx: ServiceContext;
let userId: number;
let pageId: number;

beforeAll(async () => {
  const fixture = await createWorkspaceFixture("team");
  userId = fixture.userId;
  userCtx = makeUserCtx(fixture.workspace, { userId });
  agentCtx = makeApiKeyCtx(fixture.workspace, {
    keyId: `${TEST_PREFIX}-draft`,
    userId,
    scopes: ["incidents:draft"],
  });
  readCtx = makeApiKeyCtx(fixture.workspace, {
    keyId: `${TEST_PREFIX}-read`,
    scopes: ["incidents:read"],
  });
  const row = await db
    .insert(page)
    .values({
      workspaceId: fixture.workspace.id,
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
  await db
    .delete(page)
    .where(eq(page.id, pageId))
    .catch(() => undefined);
});

const on = (ctx: ServiceContext, tx: DB): ServiceContext => ({
  ...ctx,
  db: tx,
});

type Posted = { channel: string; text: string };

function slack() {
  const posted: Posted[] = [];
  // safe because announceDraftForReview only calls chat.postMessage
  const clientFor = (() => ({
    chat: {
      postMessage: async (args: Posted) => {
        posted.push(args);
        return { ok: true };
      },
    },
  })) as unknown as SlackClientFactory;
  return { posted, clientFor };
}

/** An open incident with a Slack channel, in a workspace connected to Slack. */
async function openIncident(tx: DB, channel: string | null = "C_INCIDENT") {
  await tx.insert(integration).values({
    name: "slack-agent",
    workspaceId: userCtx.workspace.id,
    externalId: "T_DRAFT",
    credential: { botToken: "xoxb-test", botUserId: "UBOT" },
    data: { teamId: "T_DRAFT", scopes: "chat:write" },
  });
  const row = await declareIncident({
    ctx: on(userCtx, tx),
    input: {
      title: `${TEST_PREFIX}-incident`,
      severity: "minor",
      commanderId: userId,
    },
  });
  if (channel) {
    await tx
      .update(incident)
      .set({ slackChannelId: channel, slackTeamId: "T_DRAFT" })
      .where(eq(incident.id, row.id));
  }
  return row;
}

const reportInput = (incidentId?: number) => ({
  title: `${TEST_PREFIX} <!channel> report`,
  status: "investigating" as const,
  message: "We are looking into it.",
  date: new Date(),
  pageId,
  pageComponentIds: [],
  incidentId,
});

describe("announceDraftForReview", () => {
  test("an agent's draft for an open incident is linked in its channel", async () => {
    await withTestTransaction(async (tx) => {
      const row = await openIncident(tx);
      const drafted = await createStatusReport({
        ctx: on(agentCtx, tx),
        input: reportInput(row.id),
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");

      const { posted, clientFor } = slack();
      const announced = await announceDraftForReview({
        ctx: on(agentCtx, tx),
        draft: drafted.draft,
        clientFor,
        dashboardUrl: DASHBOARD,
      });
      expect(announced).toBe(true);
      expect(posted).toHaveLength(1);
      expect(posted[0].channel).toBe("C_INCIDENT");
      expect(posted[0].text).toContain(
        `<${DASHBOARD}/drafts/${drafted.draft.id}|Review and publish>`,
      );
      // the title cannot ping the channel
      expect(posted[0].text).not.toContain("<!channel>");
    });
  });

  test("a draft on the report an incident is linked to finds that incident", async () => {
    await withTestTransaction(async (tx) => {
      const row = await openIncident(tx);
      const report = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(row.id),
      });
      if (report.state !== "published") throw new Error("expected a report");
      const drafted = await addStatusReportUpdate({
        ctx: on(agentCtx, tx),
        input: {
          statusReportId: report.result.statusReport.id,
          status: "identified",
          message: "Found it.",
        },
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");

      const { posted, clientFor } = slack();
      expect(
        await announceDraftForReview({
          ctx: on(agentCtx, tx),
          draft: drafted.draft,
          clientFor,
          dashboardUrl: DASHBOARD,
        }),
      ).toBe(true);
      expect(posted).toHaveLength(1);
    });
  });

  test("nothing is posted for a person's draft, a resolved incident, no channel or no incident", async () => {
    await withTestTransaction(async (tx) => {
      const row = await openIncident(tx);
      const { posted, clientFor } = slack();
      const announce = (ctx: ServiceContext, draft: { id: number }) =>
        announceDraftForReview({
          ctx: on(ctx, tx),
          draft,
          clientFor,
          dashboardUrl: DASHBOARD,
        });

      const own = await createStatusReport({
        ctx: on(userCtx, tx),
        input: reportInput(row.id),
        draft: true,
      });
      if (own.state !== "draft") throw new Error("expected a draft");
      expect(await announce(userCtx, own.draft)).toBe(false);

      const unrelated = await createStatusReport({
        ctx: on(agentCtx, tx),
        input: reportInput(),
      });
      if (unrelated.state !== "draft") throw new Error("expected a draft");
      expect(await announce(agentCtx, unrelated.draft)).toBe(false);

      const from = new Date(Date.now() + 60 * 60 * 1000);
      const window = await createMaintenance({
        ctx: on(agentCtx, tx),
        input: {
          title: `${TEST_PREFIX}-maintenance`,
          message: "Planned.",
          from,
          to: new Date(from.getTime() + 60 * 60 * 1000),
          pageId,
          pageComponentIds: [],
        },
      });
      if (window.state !== "draft") throw new Error("expected a draft");
      expect(await announce(agentCtx, window.draft)).toBe(false);

      const late = await createStatusReport({
        ctx: on(agentCtx, tx),
        input: reportInput(row.id),
      });
      if (late.state !== "draft") throw new Error("expected a draft");
      await setIncidentStatus({
        ctx: on(userCtx, tx),
        input: { id: row.id, status: "resolved" },
      });
      expect(await announce(agentCtx, late.draft)).toBe(false);
      expect(posted).toEqual([]);

      // a draft is unpublished text: `read` cannot announce one either
      await expect(announce(readCtx, late.draft)).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  test("an incident without a Slack channel posts nothing", async () => {
    await withTestTransaction(async (tx) => {
      const row = await openIncident(tx, null);
      const drafted = await createStatusReport({
        ctx: on(agentCtx, tx),
        input: reportInput(row.id),
      });
      if (drafted.state !== "draft") throw new Error("expected a draft");
      const { posted, clientFor } = slack();
      expect(
        await announceDraftForReview({
          ctx: on(agentCtx, tx),
          draft: drafted.draft,
          clientFor,
          dashboardUrl: DASHBOARD,
        }),
      ).toBe(false);
      expect(posted).toEqual([]);
    });
  });
});
