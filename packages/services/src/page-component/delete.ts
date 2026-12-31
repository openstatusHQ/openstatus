import { and, eq } from "@openstatus/db";
import { pageComponent } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { NotFoundError } from "../errors";
import { unsubscribeSubscribersScopedOnlyToComponents } from "../page-subscriber/internal";
import { emitEvent } from "../webhook/emit";
import { DeletePageComponentInput } from "./schemas";

/**
 * Hard-delete a page component. Cascade clears
 * `status_report_to_page_component` / `maintenance_to_page_component`
 * (FK cascade delete on the join tables).
 */
export async function deletePageComponent(args: {
  ctx: ServiceContext;
  input: DeletePageComponentInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = DeletePageComponentInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(pageComponent)
      .where(
        and(
          eq(pageComponent.id, input.id),
          eq(pageComponent.workspaceId, ctx.workspace.id),
        ),
      )
      .get();
    if (!existing) throw new NotFoundError("page_component", input.id);

    // Before the cascade clears their scope rows: subscribers scoped
    // only to this component are unsubscribed, not widened to the
    // entire page (empty scope means entire page).
    await unsubscribeSubscribersScopedOnlyToComponents({
      tx,
      ctx,
      componentIds: [existing.id],
    });

    await tx.delete(pageComponent).where(eq(pageComponent.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "page_component.delete",
      entityType: "page_component",
      entityId: existing.id,
      before: existing,
    });
    await emitEvent(tx, ctx, {
      type: "page_component.deleted",
      data: { page_component: String(existing.id) },
    });
  });
}
