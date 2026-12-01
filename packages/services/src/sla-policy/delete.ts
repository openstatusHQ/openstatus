import { eq } from "@openstatus/db";
import { monitor, page, slaPolicy } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import { attachedTo, getSlaPolicyInWorkspace } from "./internal";
import { DeleteSlaPolicyInput } from "./schemas";

/** Detaches the policy from its pages and monitors, then deletes it. */
export async function deleteSlaPolicy(args: {
  ctx: ServiceContext;
  input: DeleteSlaPolicyInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = DeleteSlaPolicyInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getSlaPolicyInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const { pages, monitors } = await attachedTo(
      tx,
      ctx.workspace.id,
      existing.id,
    );
    // explicit, so the detach does not depend on foreign keys being enforced
    await tx
      .update(page)
      .set({ slaPolicyId: null })
      .where(eq(page.slaPolicyId, existing.id));
    await tx
      .update(monitor)
      .set({ slaPolicyId: null })
      .where(eq(monitor.slaPolicyId, existing.id));
    await tx.delete(slaPolicy).where(eq(slaPolicy.id, existing.id));
    await emitAudit(tx, ctx, {
      action: "sla_policy.delete",
      entityType: "sla_policy",
      entityId: existing.id,
      before: {
        ...existing,
        pageIds: pages.map((p) => p.id),
        monitorIds: monitors.map((m) => m.id),
      },
    });
  });
}
