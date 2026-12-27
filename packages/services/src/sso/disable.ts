import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireOwner, setSsoEnabled } from "./internal";
import { DisableSsoInput } from "./schemas";

/**
 * Turn SSO off for the workspace. Deliberately leaves `usersToWorkspaces`
 * untouched — this is a configuration change, not deprovisioning, and members
 * keep access through GitHub / Google.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- `setSsoEnabled` writes the row and its audit entry
export async function disableSso(args: {
  ctx: ServiceContext;
  input?: DisableSsoInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "admin");
  const input = DisableSsoInput.parse(args.input ?? {});

  await withTransaction(ctx, async (tx) => {
    await requireOwner(tx, ctx);

    await setSsoEnabled({ tx, ctx, enabled: false, reason: input.reason });
  });
}
