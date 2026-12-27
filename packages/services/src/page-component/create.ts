import { and, eq, isNull, max } from "@openstatus/db";
import { monitor, pageComponent } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ConflictError, NotFoundError } from "../errors";
import { assertWithinLimit } from "../limits";
import { assertHeartbeatNotPublic } from "../monitor/internal";
import { emitEvent } from "../webhook/emit";
import { assertGroupOnPage, assertPageInWorkspace } from "./internal";
import { CreatePageComponentInput } from "./schemas";

/**
 * Add a single component to a status page. Monitor components inherit the
 * monitor's name when the caller doesn't supply one.
 */
export async function createPageComponent(args: {
  ctx: ServiceContext;
  input: CreatePageComponentInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = CreatePageComponentInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    await assertPageInWorkspace({
      tx,
      pageId: input.pageId,
      workspaceId: ctx.workspace.id,
    });

    let name = input.name;
    if (input.type === "monitor") {
      // Soft-deleted monitors are excluded — a tombstoned monitor's id
      // shouldn't be attachable to a fresh component.
      const row = await tx
        .select({
          id: monitor.id,
          name: monitor.name,
          jobType: monitor.jobType,
        })
        .from(monitor)
        .where(
          and(
            // safe: the schema's refine guarantees monitorId on this branch
            eq(monitor.id, input.monitorId as number),
            eq(monitor.workspaceId, ctx.workspace.id),
            isNull(monitor.deletedAt),
          ),
        )
        .get();
      // Absent, soft-deleted and foreign monitors read the same.
      // safe: the schema's refine guarantees monitorId on this branch
      if (!row) throw new NotFoundError("monitor", input.monitorId as number);
      name = name ?? row.name;
      assertHeartbeatNotPublic(row, input.public);

      // `(pageId, monitorId)` is UNIQUE — pre-check so a duplicate reads as a
      // conflict rather than a raw driver constraint failure.
      const duplicate = await tx
        .select({ id: pageComponent.id })
        .from(pageComponent)
        .where(
          and(
            eq(pageComponent.pageId, input.pageId),
            eq(pageComponent.monitorId, row.id),
          ),
        )
        .get();
      if (duplicate) {
        throw new ConflictError(
          "This monitor is already a component on this page.",
        );
      }
    }

    if (input.groupId != null) {
      await assertGroupOnPage({
        tx,
        groupId: input.groupId,
        pageId: input.pageId,
        workspaceId: ctx.workspace.id,
      });
    }

    // Validation before quota, as in `notification/create`: a bad monitor id
    // or a re-added component must report what's actually wrong rather than
    // "limit reached", and neither one would consume a slot anyway.
    await assertWithinLimit({
      tx,
      workspaceId: ctx.workspace.id,
      limit: "page-components",
    });

    let order = input.order;
    if (order === undefined) {
      const last = await tx
        .select({ max: max(pageComponent.order) })
        .from(pageComponent)
        .where(eq(pageComponent.pageId, input.pageId))
        .get();
      order = (last?.max ?? -1) + 1;
    }

    const created = await tx
      .insert(pageComponent)
      .values({
        workspaceId: ctx.workspace.id,
        pageId: input.pageId,
        type: input.type,
        monitorId: input.type === "monitor" ? input.monitorId : null,
        name: name ?? "",
        description: input.description ?? null,
        order,
        groupId: input.groupId ?? null,
        public: input.public ?? false,
      })
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page_component.create",
      entityType: "page_component",
      entityId: created.id,
      after: created,
    });
    await emitEvent(tx, ctx, {
      type: "page_component.created",
      data: { page_component: String(created.id) },
    });

    return created;
  });
}
