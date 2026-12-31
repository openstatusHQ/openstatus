import { and, eq, inArray } from "@openstatus/db";
import {
  escalationRun,
  notification,
  outbox,
  usersToWorkspaces,
} from "@openstatus/db/src/schema";
import {
  type EscalationPathDefinition,
  advanceRun,
} from "@openstatus/escalation";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import {
  ConcurrentUpdateError,
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "../../errors";
import {
  acknowledgeEscalationRun,
  cancelEscalationRun,
  commitEscalationStepTransition,
  createEscalationPath,
  deleteEscalationPath,
  dryRunEscalationPath,
  failStaleEscalationRuns,
  findExistingEscalationRunIds,
  getEscalationPath,
  getEscalationRun,
  listEscalationPaths,
  listEscalationRunEvents,
  listEscalationRuns,
  loadEscalationDeliveryBatch,
  loadEscalationRunForStep,
  markEscalationRunFailed,
  recordEscalationDeliveryOutcome,
  resolveEscalationRun,
  triggerEscalation,
  updateEscalationPath,
  updateEscalationRunLiveState,
} from "../index";
import {
  ESCALATION_STEP_DEADLINE_SECONDS,
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
} from "../kinds";

let ctx: ServiceContext;
let otherCtx: ServiceContext;
let userId: number;
let otherUserId: number;
let channelId: number;
let otherChannelId: number;
let savedFeatures: string | undefined;

beforeAll(async () => {
  const processEnv: Record<string, string | undefined> = process.env;
  savedFeatures = processEnv.OPENSTATUS_FEATURES;
  processEnv.OPENSTATUS_FEATURES = "alerts";

  const team = await createWorkspaceFixture("team");
  userId = team.userId;
  ctx = makeUserCtx(team.workspace, { userId });

  const other = await createWorkspaceFixture("team");
  otherUserId = other.userId;
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });

  const [ch1] = await (
    await import("@openstatus/db")
  ).db
    .insert(notification)
    .values({
      name: "ops-primary",
      provider: "slack",
      data: "{}",
      workspaceId: team.workspace.id,
    })
    .returning({ id: notification.id });
  const [ch2] = await (
    await import("@openstatus/db")
  ).db
    .insert(notification)
    .values({
      name: "other-ws-channel",
      provider: "slack",
      data: "{}",
      workspaceId: other.workspace.id,
    })
    .returning({ id: notification.id });

  channelId = ch1?.id ?? 0;
  otherChannelId = ch2?.id ?? 0;
});

afterAll(() => {
  const processEnv: Record<string, string | undefined> = process.env;
  if (savedFeatures === undefined) {
    delete processEnv.OPENSTATUS_FEATURES;
  } else {
    processEnv.OPENSTATUS_FEATURES = savedFeatures;
  }
});

function sampleDef(notificationId: number): EscalationPathDefinition {
  return {
    schemaVersion: 1,
    timezone: "Europe/Paris",
    steps: [
      {
        type: "notify",
        label: "Page primary",
        targets: [{ type: "channel", notificationId }],
        urgency: "high",
        message: "[{{severity}}] {{title}}",
      },
      { type: "wait", duration: "5m" },
      {
        type: "notify",
        label: "Follow up",
        targets: [{ type: "channel", notificationId }],
        urgency: "low",
      },
    ],
  };
}

describe("feature flag & scopes", () => {
  test("rejects escalation verbs when alerts feature is disabled", async () => {
    const processEnv: Record<string, string | undefined> = process.env;
    const prev = processEnv.OPENSTATUS_FEATURES;
    delete processEnv.OPENSTATUS_FEATURES;
    try {
      await expect(listEscalationPaths({ ctx })).rejects.toThrow(
        ForbiddenError,
      );
    } finally {
      if (prev === undefined) {
        delete processEnv.OPENSTATUS_FEATURES;
      } else {
        processEnv.OPENSTATUS_FEATURES = prev;
      }
    }
  });

  test("enforces incidents:read and incidents:write scopes", async () => {
    const readKey = makeApiKeyCtx(ctx.workspace, {
      keyId: "key-read",
      scopes: ["incidents:read"],
    });
    const otherGroupKey = makeApiKeyCtx(ctx.workspace, {
      keyId: "key-monitors",
      scopes: ["monitors:write"],
    });

    await expect(listEscalationPaths({ ctx: otherGroupKey })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      createEscalationPath({
        ctx: readKey,
        input: {
          name: "Denied",
          definition: sampleDef(channelId),
        },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createEscalationPath({
        ctx: otherGroupKey,
        input: {
          name: "Denied",
          definition: sampleDef(channelId),
        },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      updateEscalationPath({
        ctx: readKey,
        input: { id: 1, name: "Denied" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      deleteEscalationPath({
        ctx: readKey,
        input: { id: 1 },
      }),
    ).rejects.toThrow(ForbiddenError);

    // incidents:read succeeds on reads
    expect(Array.isArray(await listEscalationPaths({ ctx: readKey }))).toBe(
      true,
    );

    // escalation_run scope checks (read-only + other-group key)
    await expect(
      getEscalationRun({ ctx: otherGroupKey, input: { runId: 1 } }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      triggerEscalation({
        ctx: readKey,
        input: { pathId: 1, title: "Nope", severity: "critical" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      triggerEscalation({
        ctx: otherGroupKey,
        input: { pathId: 1, title: "Nope", severity: "critical" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      acknowledgeEscalationRun({ ctx: readKey, input: { runId: 1 } }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      resolveEscalationRun({ ctx: readKey, input: { runId: 1 } }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      resolveEscalationRun({ ctx: otherGroupKey, input: { runId: 1 } }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      cancelEscalationRun({ ctx: readKey, input: { runId: 1 } }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      updateEscalationRunLiveState({
        ctx: readKey,
        input: { runId: 1, severity: "minor" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      updateEscalationRunLiveState({
        ctx: otherGroupKey,
        input: { runId: 1, severity: "minor" },
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe("escalation path CRUD & dryRun", () => {
  test("accepts member user targets, describes them, and rejects non-members on create and update", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const definitionFor = (
        targetUserId: number,
      ): EscalationPathDefinition => ({
        schemaVersion: 1,
        timezone: "UTC",
        steps: [
          {
            type: "notify",
            targets: [{ type: "user", userId: targetUserId }],
            urgency: "high",
          },
          { type: "end" },
        ],
      });

      const created = await createEscalationPath({
        ctx: c,
        input: {
          name: "User push path",
          definition: definitionFor(userId),
        },
      });
      const described = await getEscalationPath({
        ctx: c,
        input: { id: created.id },
      });
      expect(described.descriptionMarkdown).toContain("Test User");
      expect(described.descriptionMarkdown).toContain("(push)");

      await expect(
        createEscalationPath({
          ctx: c,
          input: {
            name: "Non-member target",
            definition: definitionFor(otherUserId),
          },
        }),
      ).rejects.toThrow(ValidationError);
      await expect(
        updateEscalationPath({
          ctx: c,
          input: {
            id: created.id,
            definition: definitionFor(otherUserId),
          },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("normalizes, validates, rejects cross-workspace channels, audits, versions, and soft-deletes", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };

      await expect(
        createEscalationPath({
          ctx: c,
          input: {
            name: "Cross WS",
            definition: sampleDef(otherChannelId),
          },
        }),
      ).rejects.toThrow(ValidationError);

      const created = await createEscalationPath({
        ctx: c,
        input: {
          name: "Primary On-Call",
          description: "Main escalation",
          definition: sampleDef(channelId),
        },
      });
      expect(created.version).toBe(1);
      // Optional step IDs are normalized on save
      expect(created.definition.steps[0]?.id).toBe("page-primary");
      expect(created.definition.steps[1]?.id).toBe("wait-1");
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "escalation_path.create",
        entityType: "escalation_path",
        entityId: created.id,
        db: tx,
      });

      const fetched = await getEscalationPath({
        ctx: c,
        input: { id: created.id },
      });
      expect(fetched.descriptionMarkdown).toContain("ops-primary");
      expect(fetched.descriptionMarkdown).toContain("slack");

      const updated = await updateEscalationPath({
        ctx: c,
        input: {
          id: created.id,
          name: "Primary On-Call v2",
          definition: {
            ...sampleDef(channelId),
            steps: [
              {
                type: "notify",
                label: "Urgent page",
                targets: [{ type: "channel", notificationId: channelId }],
                urgency: "high",
              },
            ],
          },
        },
      });
      expect(updated.version).toBe(2);
      // an edit made from the version before that one must not replace it
      await expect(
        updateEscalationPath({
          ctx: c,
          input: {
            id: created.id,
            version: 1,
            definition: sampleDef(channelId),
          },
        }),
      ).rejects.toBeInstanceOf(ConcurrentUpdateError);
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "escalation_path.update",
        entityType: "escalation_path",
        entityId: created.id,
        db: tx,
      });

      const enabledOnly = await listEscalationPaths({
        ctx: c,
        input: { enabled: true },
      });
      expect(enabledOnly.some((p) => p.id === created.id)).toBe(true);

      const simSaved = await dryRunEscalationPath({
        ctx: c,
        input: {
          pathId: created.id,
          scenario: {
            trigger: {
              title: "Latency spike",
              severity: "critical",
              attributes: {},
              triggeredAt: "2026-03-02T09:00:00.000Z",
            },
            startAt: "2026-03-02T09:00:00.000Z",
          },
        },
      });
      expect(simSaved.outcome).toBe("completed");
      expect(simSaved.notifications).toHaveLength(1);

      const simInline = await dryRunEscalationPath({
        ctx: c,
        input: {
          definition: sampleDef(channelId),
          scenario: {
            trigger: {
              title: "Inline test",
              severity: "major",
              attributes: {},
              triggeredAt: "2026-03-02T09:00:00.000Z",
            },
            startAt: "2026-03-02T09:00:00.000Z",
            acknowledgeAtSeconds: 60,
          },
        },
      });
      expect(simInline.outcome).toBe("acknowledged");
      expect(simInline.notifications).toHaveLength(1);

      await deleteEscalationPath({ ctx: c, input: { id: created.id } });
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "escalation_path.delete",
        entityType: "escalation_path",
        entityId: created.id,
        db: tx,
      });
      const afterDelete = await listEscalationPaths({ ctx: c });
      expect(afterDelete.some((p) => p.id === created.id)).toBe(false);
    });
  });
});

describe("escalation run lifecycle, dedup, snapshot isolation & runtime helpers", () => {
  test("triggers with idempotencyKey dedup, isolates snapshot, handles ack -> resolve and cancels outbox", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const path = await createEscalationPath({
        ctx: c,
        input: {
          name: "Lifecycle Path",
          definition: sampleDef(channelId),
        },
      });

      const first = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path.id,
          idempotencyKey: "req-123",
          title: "DB down",
          summary: "Primary unreachable",
          severity: "critical",
          attributes: { env: "prod" },
        },
      });
      expect(first.deduped).toBe(false);
      expect(first.run.status).toBe("running");

      // Dedup replay returns the same run without extra audit rows
      const replay = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path.id,
          idempotencyKey: "req-123",
          title: "DB down (retry)",
          severity: "critical",
        },
      });
      expect(replay.deduped).toBe(true);
      expect(replay.run.id).toBe(first.run.id);

      const audits = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "escalation_run",
        entityId: first.run.id,
        db: tx,
      });
      expect(audits).toHaveLength(1);

      // Update path and soft-delete it: active run keeps its snapshot
      await updateEscalationPath({
        ctx: c,
        input: {
          id: path.id,
          definition: {
            schemaVersion: 1,
            steps: [{ type: "end", reason: "Replaced" }],
          },
        },
      });
      await deleteEscalationPath({ ctx: c, input: { id: path.id } });

      const loaded = await loadEscalationRunForStep({
        runId: first.run.id,
        db: tx,
      });
      expect(loaded?.definitionSnapshot.steps).toHaveLength(3);

      // Update live state while running
      const liveUpdated = await updateEscalationRunLiveState({
        ctx: c,
        input: {
          runId: first.run.id,
          severity: "major",
          liveAttributes: { owner: "sre" },
        },
      });
      expect(liveUpdated.severity).toBe("major");
      expect(liveUpdated.liveAttributes).toEqual({ owner: "sre" });
      expect(
        (
          await readAuditLog({
            workspaceId: ctx.workspace.id,
            entityType: "escalation_run",
            entityId: first.run.id,
            db: tx,
          })
        ).filter((r) => r.action === "escalation_run.update"),
      ).toHaveLength(1);

      // Acknowledge cancels pending outbox rows and moves running -> acknowledged
      const acked = await acknowledgeEscalationRun({
        ctx: c,
        input: {
          runId: first.run.id,
          note: "Looking into it",
          surface: "mobile_notification",
        },
      });
      expect(acked.status).toBe("acknowledged");
      expect(acked.acknowledgedAt).not.toBeNull();
      expect(acked.acknowledgedBy).toBe(userId);
      expect(
        (
          await readAuditLog({
            workspaceId: ctx.workspace.id,
            entityType: "escalation_run",
            entityId: first.run.id,
            db: tx,
          })
        ).filter((r) => r.action === "escalation_run.update"),
      ).toHaveLength(2);

      const pendingAfterAck = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.subjectKey, escalationRunSubjectKey(first.run.id)),
            eq(outbox.deliveryStatus, "pending"),
          ),
        )
        .all();
      expect(pendingAfterAck).toHaveLength(0);

      // Double-ack is ConflictError
      await expect(
        acknowledgeEscalationRun({
          ctx: c,
          input: { runId: first.run.id },
        }),
      ).rejects.toThrow(ConflictError);

      // Resolve after acknowledge preserves both timestamps
      const resolved = await resolveEscalationRun({
        ctx: c,
        input: {
          runId: first.run.id,
          note: "Recovered",
          surface: "mobile_app",
        },
      });
      expect(resolved.status).toBe("resolved");
      expect(resolved.acknowledgedAt).not.toBeNull();
      expect(resolved.resolvedAt).not.toBeNull();
      expect(resolved.resolvedBy).toBe(userId);
      expect(
        (
          await readAuditLog({
            workspaceId: ctx.workspace.id,
            entityType: "escalation_run",
            entityId: first.run.id,
            db: tx,
          })
        ).filter((r) => r.action === "escalation_run.update"),
      ).toHaveLength(3);

      const fetched = await getEscalationRun({
        ctx: c,
        input: { runId: first.run.id },
      });
      expect(fetched.id).toBe(first.run.id);

      const listed = await listEscalationRuns({
        ctx: c,
        input: { pathId: path.id, status: "resolved" },
      });
      expect(listed.data).toHaveLength(1);

      const events = await listEscalationRunEvents({
        ctx: c,
        input: { runId: first.run.id },
      });
      expect(events.map((e) => e.type)).toEqual([
        "triggered",
        "live_state_updated",
        "acknowledged",
        "resolved",
      ]);
      expect(
        events.find((event) => event.type === "acknowledged")?.metadata,
      ).toEqual({
        userId,
        surface: "mobile_notification",
      });
      expect(
        events.find((event) => event.type === "resolved")?.metadata,
      ).toEqual({
        userId,
        surface: "mobile_app",
      });

      // Cancel works on running runs
      const path2 = await createEscalationPath({
        ctx: c,
        input: {
          name: "Cancel Path",
          definition: sampleDef(channelId),
        },
      });
      const second = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path2.id,
          title: "To cancel",
          severity: "minor",
        },
      });
      const canceled = await cancelEscalationRun({
        ctx: c,
        input: { runId: second.run.id },
      });
      expect(canceled.status).toBe("canceled");

      const third = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path2.id,
          title: "Still open",
          severity: "minor",
        },
      });
      // Paged runs are produced through the real writer chain
      // (advanceRun -> commitEscalationStepTransition), never by seeding
      // event metadata directly: the filter must match what the
      // interpreter actually records on `notify_queued` events.
      await tx.insert(usersToWorkspaces).values({
        userId: otherUserId,
        workspaceId: c.workspace.id,
        role: "member",
      });
      const userNotifyDef = (
        targetUserId: number,
      ): EscalationPathDefinition => ({
        schemaVersion: 1,
        timezone: "UTC",
        steps: [
          {
            type: "notify",
            targets: [{ type: "user", userId: targetUserId }],
            urgency: "high",
          },
          { type: "wait", duration: "5m" },
          { type: "end" },
        ],
      });
      const driveNotify = async (runId: number, pathName: string) => {
        const loaded = await loadEscalationRunForStep({ runId, db: tx });
        if (!loaded) throw new Error("run missing");
        const result = await advanceRun(
          loaded.definitionSnapshot,
          loaded.state,
          {
            trigger: {
              title: loaded.title,
              summary: loaded.summary,
              severity: loaded.severity,
              attributes: {},
              triggeredAt: loaded.createdAt.toISOString(),
            },
            liveState: {
              severity: loaded.severity,
              liveAttributes: loaded.liveAttributes,
            },
            runStartedAt: loaded.createdAt.toISOString(),
            now: new Date(),
          },
        );
        const committed = await commitEscalationStepTransition({
          runId: loaded.id,
          workspaceId: c.workspace.id,
          pathName,
          expectedStepSeq: loaded.stepSeq,
          runTitle: loaded.title,
          runSummary: loaded.summary,
          runSeverity: loaded.severity,
          triggeredAt: loaded.createdAt.toISOString(),
          result,
          db: tx,
        });
        expect(committed.applied).toBe(true);
      };

      const pagedOpenPath = await createEscalationPath({
        ctx: c,
        input: { name: "Paged open", definition: userNotifyDef(userId) },
      });
      const pagedOpen = await triggerEscalation({
        ctx: c,
        input: {
          pathId: pagedOpenPath.id,
          title: "Paged open",
          severity: "critical",
        },
      });
      await driveNotify(pagedOpen.run.id, pagedOpenPath.name);

      const pagedClosedPath = await createEscalationPath({
        ctx: c,
        input: { name: "Paged closed", definition: userNotifyDef(userId) },
      });
      const pagedClosed = await triggerEscalation({
        ctx: c,
        input: {
          pathId: pagedClosedPath.id,
          title: "Paged closed",
          severity: "critical",
        },
      });
      await driveNotify(pagedClosed.run.id, pagedClosedPath.name);
      await cancelEscalationRun({
        ctx: c,
        input: { runId: pagedClosed.run.id },
      });

      const otherPagedPath = await createEscalationPath({
        ctx: c,
        input: {
          name: "Paged other user",
          definition: userNotifyDef(otherUserId),
        },
      });
      const otherPaged = await triggerEscalation({
        ctx: c,
        input: {
          pathId: otherPagedPath.id,
          title: "Paged other user",
          severity: "critical",
        },
      });
      await driveNotify(otherPaged.run.id, otherPagedPath.name);

      const firstPage = await listEscalationRuns({
        ctx: c,
        input: { pagedUserId: userId, limit: 1 },
      });
      expect(firstPage.data.map((run) => run.id)).toEqual([pagedOpen.run.id]);
      expect(firstPage.nextCursor).toEqual({
        open: true,
        id: pagedOpen.run.id,
        seen: [pagedOpen.run.id],
      });
      const cursor = firstPage.nextCursor;
      if (cursor === null) {
        throw new Error("Expected another page of escalation runs");
      }

      const secondPage = await listEscalationRuns({
        ctx: c,
        input: { pagedUserId: userId, limit: 1, cursor },
      });
      expect(secondPage.data.map((run) => run.id)).toEqual([
        pagedClosed.run.id,
      ]);
      expect(secondPage.nextCursor).toBeNull();

      const openFirst = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id },
      });
      expect(openFirst.data.map((run) => run.id)).toEqual([
        third.run.id,
        second.run.id,
      ]);

      // An older open run and a newer closed run: id order and open-first
      // order disagree, so the assertions below only hold if open runs really
      // come first.
      const olderOpen = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path2.id,
          title: "Open before closed",
          severity: "minor",
        },
      });
      const newerClosed = await triggerEscalation({
        ctx: c,
        input: {
          pathId: path2.id,
          title: "Closed after open",
          severity: "minor",
        },
      });
      const closed = await cancelEscalationRun({
        ctx: c,
        input: { runId: newerClosed.run.id },
      });
      expect(closed.status).toBe("canceled");

      const ordered = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id },
      });
      expect(ordered.data.map((run) => run.id)).toEqual([
        olderOpen.run.id,
        third.run.id,
        newerClosed.run.id,
        second.run.id,
      ]);

      // A page limit that splits the open runs from the closed ones must
      // still hand back the older open run first.
      const openPage = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id, limit: 2 },
      });
      expect(openPage.data.map((run) => run.id)).toEqual([
        olderOpen.run.id,
        third.run.id,
      ]);
      const openCursor = openPage.nextCursor;
      if (openCursor === null) {
        throw new Error("Expected another page of escalation runs");
      }
      expect(openCursor).toEqual({
        open: true,
        id: third.run.id,
        seen: [olderOpen.run.id, third.run.id],
      });

      const closedPage = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id, limit: 2, cursor: openCursor },
      });
      expect(closedPage.data.map((run) => run.id)).toEqual([
        newerClosed.run.id,
        second.run.id,
      ]);

      // A run that closes between pages moves across the seek boundary:
      // the cursor's seen ids exclude it instead of re-serving it.
      const driftPage = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id, limit: 1 },
      });
      expect(driftPage.data.map((run) => run.id)).toEqual([olderOpen.run.id]);
      const driftCursor = driftPage.nextCursor;
      if (driftCursor === null) {
        throw new Error("Expected another page of escalation runs");
      }
      await cancelEscalationRun({
        ctx: c,
        input: { runId: olderOpen.run.id },
      });
      const driftSecond = await listEscalationRuns({
        ctx: c,
        input: { pathId: path2.id, limit: 2, cursor: driftCursor },
      });
      // The canceled run is excluded by its seen id; the still-open run
      // (not yet returned) leads, then the newest closed one.
      expect(driftSecond.data.map((run) => run.id)).toEqual([
        third.run.id,
        newerClosed.run.id,
      ]);
      expect(driftSecond.data.map((run) => run.id)).not.toContain(
        olderOpen.run.id,
      );

      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "escalation_run.update",
        entityType: "escalation_run",
        entityId: second.run.id,
        db: tx,
      });
    });
  });

  test("commitEscalationStepTransition enforces CAS, unique intentIndex dedup keys, and failed cancels without deliveries", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const path = await createEscalationPath({
        ctx: c,
        input: {
          name: "Runtime Path",
          definition: sampleDef(channelId),
        },
      });
      const { run } = await triggerEscalation({
        ctx: c,
        input: { pathId: path.id, title: "Multi notify", severity: "critical" },
      });

      // Stale expectedStepSeq rejected cleanly
      const stale = await commitEscalationStepTransition({
        runId: run.id,
        workspaceId: ctx.workspace.id,
        pathName: path.name,
        expectedStepSeq: 99,
        runTitle: run.title,
        runSummary: run.summary,
        runSeverity: run.severity,
        triggeredAt: run.createdAt.toISOString(),
        result: {
          outcome: "waiting",
          waitNodeId: "wait-1",
          waitSeconds: 300,
          nextState: {
            frames: [{ kind: "root", nextIndex: 2 }],
            totalStepsExecuted: 3,
          },
          intents: [],
          trace: [],
        },
        db: tx,
      });
      expect(stale.applied).toBe(false);

      // Two notify intents in one tick get distinct intentIndex dedup keys
      const applied = await commitEscalationStepTransition({
        runId: run.id,
        workspaceId: ctx.workspace.id,
        pathName: path.name,
        expectedStepSeq: 0,
        runTitle: run.title,
        runSummary: run.summary,
        runSeverity: run.severity,
        triggeredAt: run.createdAt.toISOString(),
        result: {
          outcome: "waiting",
          waitNodeId: "wait-1",
          waitSeconds: 300,
          nextState: {
            frames: [{ kind: "root", nextIndex: 2 }],
            totalStepsExecuted: 3,
          },
          intents: [
            {
              nodeId: "n1",
              targets: [{ type: "channel", notificationId: channelId }],
              urgency: "high",
              renderedTitle: "First",
              renderedMessage: "First msg",
            },
            {
              nodeId: "n2",
              targets: [{ type: "channel", notificationId: channelId }],
              urgency: "low",
              renderedTitle: "Second",
              renderedMessage: "Second msg",
            },
          ],
          trace: [
            { nodeId: "n1", type: "notify_queued", summary: "Queued first" },
            { nodeId: "n2", type: "notify_queued", summary: "Queued second" },
            { nodeId: "wait-1", type: "waiting", summary: "Waiting 5m" },
          ],
        },
        db: tx,
      });
      expect(applied).toEqual({
        applied: true,
        enqueuedDeliveries: 2,
        scheduledNextStep: true,
      });

      const deliveries = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
            eq(outbox.kind, "escalation.delivery"),
          ),
        )
        .all();
      expect(deliveries).toHaveLength(2);
      expect(new Set(deliveries.map((d) => d.dedupKey)).size).toBe(2);

      const batch = await loadEscalationDeliveryBatch({
        runIds: [run.id],
        notificationIds: [channelId],
        workspaceIds: [ctx.workspace.id],
        db: tx,
      });
      expect(batch.runs.get(run.id)?.id).toBe(run.id);
      expect(batch.notifications.get(channelId)?.id).toBe(channelId);

      await recordEscalationDeliveryOutcome({
        runId: run.id,
        workspaceId: ctx.workspace.id,
        stepSeq: 0,
        nodeId: "n1",
        type: "delivery_succeeded",
        summary: "Sent to slack #ops-primary",
        db: tx,
      });

      // Failed outcome does NOT enqueue deliveries and cancels stray pending rows
      const failed = await commitEscalationStepTransition({
        runId: run.id,
        workspaceId: ctx.workspace.id,
        pathName: path.name,
        expectedStepSeq: 1,
        runTitle: run.title,
        runSummary: run.summary,
        runSeverity: run.severity,
        triggeredAt: run.createdAt.toISOString(),
        result: {
          outcome: "failed",
          error: "Corrupted cursor",
          nextState: { frames: [], totalStepsExecuted: 3 },
          intents: [
            {
              nodeId: "should-not-enqueue",
              targets: [{ type: "channel", notificationId: channelId }],
              urgency: "high",
              renderedTitle: "Nope",
              renderedMessage: "Nope",
            },
          ],
          trace: [
            { nodeId: null, type: "failed", summary: "Corrupted cursor" },
          ],
        },
        db: tx,
      });
      expect(failed).toEqual({
        applied: true,
        enqueuedDeliveries: 0,
        scheduledNextStep: false,
      });

      const pendingAfterFail = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.subjectKey, escalationRunSubjectKey(run.id)),
            eq(outbox.deliveryStatus, "pending"),
          ),
        )
        .all();
      expect(pendingAfterFail).toHaveLength(0);
    });
  });

  test("markEscalationRunFailed and failStaleEscalationRuns recover dead/orphaned runs", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const path = await createEscalationPath({
        ctx: c,
        input: {
          name: "Stale Path",
          definition: sampleDef(channelId),
        },
      });
      const { run: deadRun } = await triggerEscalation({
        ctx: c,
        input: { pathId: path.id, title: "Dead step", severity: "critical" },
      });
      await markEscalationRunFailed({
        runId: deadRun.id,
        error: "Exceeded retries",
        db: tx,
      });
      const deadAfter = await getEscalationRun({
        ctx: c,
        input: { runId: deadRun.id },
      });
      expect(deadAfter.status).toBe("failed");
      expect(deadAfter.lastError).toBe("Exceeded retries");

      // Orphaned stale run: backdate createdAt AND mark its outbox step row settled
      const { run: staleRun } = await triggerEscalation({
        ctx: c,
        input: { pathId: path.id, title: "Stale run", severity: "major" },
      });
      const oldDate = new Date(
        Date.now() - (ESCALATION_STEP_DEADLINE_SECONDS + 300) * 1000,
      );
      await tx
        .update(escalationRun)
        .set({ createdAt: oldDate, nextStepAt: oldDate })
        .where(eq(escalationRun.id, staleRun.id));
      // Real dead-lettering removes the row from `outbox`.
      await tx
        .delete(outbox)
        .where(
          and(
            eq(outbox.kind, escalationStep.kind),
            eq(outbox.dedupKey, escalationStepDedupKey(staleRun.id, 0)),
          ),
        );

      // Run with an active pending step row MUST NOT be failed even if old
      const { run: stillPendingRun } = await triggerEscalation({
        ctx: c,
        input: { pathId: path.id, title: "Still pending", severity: "major" },
      });
      await tx
        .update(escalationRun)
        .set({ createdAt: oldDate, nextStepAt: oldDate })
        .where(eq(escalationRun.id, stillPendingRun.id));

      const sweep = await failStaleEscalationRuns({ db: tx });
      expect(sweep.failed).toBeGreaterThanOrEqual(1);

      const rows = await tx
        .select()
        .from(escalationRun)
        .where(inArray(escalationRun.id, [staleRun.id, stillPendingRun.id]))
        .all();
      const byId = new Map(rows.map((r) => [r.id, r]));
      expect(byId.get(staleRun.id)?.status).toBe("failed");
      expect(byId.get(stillPendingRun.id)?.status).toBe("running");

      // findExistingEscalationRunIds handles empty input, deduplication, and missing IDs
      expect(
        await findExistingEscalationRunIds({ runIds: [], db: tx }),
      ).toEqual(new Set());
      expect(
        await findExistingEscalationRunIds({
          runIds: [staleRun.id, staleRun.id, 999_999_999],
          db: tx,
        }),
      ).toEqual(new Set([staleRun.id]));

      // Clean cross-workspace check: otherCtx cannot read our run
      await expect(
        getEscalationRun({
          ctx: { ...otherCtx, db: tx },
          input: { runId: staleRun.id },
        }),
      ).rejects.toThrow();
    });
  });
});
