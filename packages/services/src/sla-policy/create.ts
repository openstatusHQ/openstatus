import { slaPolicy } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { requireFeature } from "../features";
import { clearOtherDefaults, parseConfiguration } from "./internal";
import { CreateSlaPolicyInput } from "./schemas";

export async function createSlaPolicy(args: {
  ctx: ServiceContext;
  input: CreateSlaPolicyInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = CreateSlaPolicyInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const row = await tx
      .insert(slaPolicy)
      .values({
        workspaceId: ctx.workspace.id,
        name: input.name,
        type: input.type,
        isDefault: input.isDefault,
        target: input.target,
        configuration: parseConfiguration(input.type, input.configuration),
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();
    if (row.isDefault) {
      await clearOtherDefaults({ tx, ctx, type: row.type, exceptId: row.id });
    }
    await emitAudit(tx, ctx, {
      action: "sla_policy.create",
      entityType: "sla_policy",
      entityId: row.id,
      after: row,
    });
    return row;
  });
}
