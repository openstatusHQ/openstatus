import { eq } from "@openstatus/db";
import { page } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { forgetCascadedPageUpdates } from "../page-update/enqueue";
import { getPageInWorkspace } from "./internal";
import { DeletePageInput } from "./schemas";

/** Delete a page. FK cascade clears pageComponents / statusReports / … */
export async function deletePage(args: {
  ctx: ServiceContext;
  input: DeletePageInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = DeletePageInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    // the cascade removes its reports, maintenances and their updates
    await forgetCascadedPageUpdates({ tx, scope: { pageId: existing.id } });
    await tx.delete(page).where(eq(page.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "page.delete",
      entityType: "page",
      entityId: existing.id,
      before: existing,
    });
  });
}
