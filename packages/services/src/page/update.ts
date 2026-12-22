import { and, eq } from "@openstatus/db";
import { page } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { getReadDb, type ServiceContext, withTransaction } from "../context";
import { LimitExceededError } from "../errors";
import { emitEvent } from "../webhook/emit";
import {
  assertAccessTypeAllowed,
  assertCustomDomainAvailable,
  assertSenderDomainAvailable,
  assertSlugAvailable,
  getPageInWorkspace,
} from "./internal";
import {
  UpdatePageAppearanceInput,
  UpdatePageConfigurationInput,
  UpdatePageCustomDomainInput,
  UpdatePageCustomThemeInput,
  UpdatePageGeneralInput,
  UpdatePageLinksInput,
  UpdatePageLocalesInput,
  UpdatePagePasswordProtectionInput,
  SetPageSenderDomainInput,
  UpdatePageSenderDomainInput,
  UpdatePageSenderDomainStatusInput,
  UpdatePageSubscriptionChannelsInput,
  UpdatePageTimezoneInput,
} from "./schemas";

export async function updatePageGeneral(args: {
  ctx: ServiceContext;
  input: UpdatePageGeneralInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageGeneralInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    if (input.slug !== existing.slug) {
      await assertSlugAvailable({
        tx,
        slug: input.slug,
        excludePageId: existing.id,
      });
    }

    const updated = await tx
      .update(page)
      .set({
        title: input.title,
        slug: input.slug,
        description: input.description ?? "",
        icon: input.icon ?? "",
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageCustomDomain(args: {
  ctx: ServiceContext;
  input: UpdatePageCustomDomainInput;
}): Promise<{ existingDomain: string | null }> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageCustomDomainInput.parse(args.input);

  if (input.customDomain && !ctx.workspace.limits["custom-domain"]) {
    throw new LimitExceededError("custom-domain", 0);
  }

  return withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    await assertCustomDomainAvailable({
      tx,
      customDomain: input.customDomain,
      excludePageId: existing.id,
    });

    const updated = await tx
      .update(page)
      .set({ customDomain: input.customDomain, updatedAt: new Date() })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });

    return { existingDomain: existing.customDomain };
  });
}

/**
 * Check a sender domain can be set before the transport layer registers it
 * with Resend, so a rejected save never leaves a domain behind there.
 */
export async function assertPageSenderDomainAllowed(args: {
  ctx: ServiceContext;
  input: SetPageSenderDomainInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = SetPageSenderDomainInput.parse(args.input);

  if (input.senderDomain && !ctx.workspace.limits["custom-domain"]) {
    throw new LimitExceededError("custom-domain", 0);
  }

  const db = getReadDb(ctx);
  await getPageInWorkspace({
    tx: db,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
  await assertSenderDomainAvailable({
    tx: db,
    senderDomain: input.senderDomain,
    excludePageId: input.id,
  });
}

export async function updatePageSenderDomain(args: {
  ctx: ServiceContext;
  input: UpdatePageSenderDomainInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageSenderDomainInput.parse(args.input);

  if (input.senderDomain && !ctx.workspace.limits["custom-domain"]) {
    throw new LimitExceededError("custom-domain", 0);
  }

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    await assertSenderDomainAvailable({
      tx,
      senderDomain: input.senderDomain,
      excludePageId: existing.id,
    });

    const updated = await tx
      .update(page)
      .set({
        senderDomain: input.senderDomain || null,
        senderDomainResendId: input.senderDomain ? input.resendId : null,
        senderDomainStatus: input.senderDomain ? input.status : null,
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

/** Store the latest status Resend reported for the page's sender domain. */
export async function updatePageSenderDomainStatus(args: {
  ctx: ServiceContext;
  input: UpdatePageSenderDomainStatusInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageSenderDomainStatusInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    if (
      !existing.senderDomain ||
      existing.senderDomainResendId !== input.resendId ||
      existing.senderDomainStatus === input.status
    )
      return;

    const updated = await tx
      .update(page)
      .set({ senderDomainStatus: input.status, updatedAt: new Date() })
      .where(
        and(
          eq(page.id, existing.id),
          eq(page.senderDomainResendId, input.resendId),
        ),
      )
      .returning()
      .get();
    if (!updated) return;

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
  });
}

/**
 * Update the page's access-type + all the fields scoped to it
 * (password / authEmailDomains / allowedIpRanges / allowIndex).
 *
 * The legacy boolean `passwordProtected` column isn't touched here —
 * it's schema-deprecated and the v1 REST read path derives it from
 * `accessType` via `normalizePasswordProtected` (see
 * `apps/server/src/routes/v1/pages/schema.ts`). Deliberately omitted
 * so we're not writing two sources of truth for the same signal.
 */
export async function updatePagePasswordProtection(args: {
  ctx: ServiceContext;
  input: UpdatePagePasswordProtectionInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePagePasswordProtectionInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    assertAccessTypeAllowed(
      ctx.workspace,
      {
        accessType: input.accessType,
        allowedIpRanges: input.allowedIpRanges ?? null,
        allowIndex: input.allowIndex,
      },
      existing,
    );

    const updated = await tx
      .update(page)
      .set({
        accessType: input.accessType,
        // `|| null` (not `??`) on both array columns so three inputs
        // all clear the DB value: `undefined`, `null`, and `[]`. An
        // empty array joins to `""`, which `??` wouldn't coerce — we'd
        // persist the empty string instead of nulling the column,
        // leaving a misleading "present but blank" state. `|| null`
        // treats `""` as falsy and maps it to `null`, while real
        // non-empty joins (e.g. `"a@b.com"` / `"10.0.0.0/24"`) pass
        // through unchanged.
        authEmailDomains: input.authEmailDomains?.join(",") || null,
        // Drop a retired password; `undefined` keeps the stored one.
        password: input.accessType === "password" ? input.password : null,
        allowedIpRanges: input.allowedIpRanges?.join(",") || null,
        ...(input.allowIndex !== undefined && { allowIndex: input.allowIndex }),
        // A private page kept by a downgrade may carry `false`, which free
        // has no switch to undo once the page is public.
        ...(input.accessType === "public" &&
          !ctx.workspace.limits["no-index"] && { allowIndex: true }),
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageAppearance(args: {
  ctx: ServiceContext;
  input: UpdatePageAppearanceInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageAppearanceInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const currentConfiguration =
      typeof existing.configuration === "object" &&
      existing.configuration !== null
        ? (existing.configuration as Record<string, unknown>)
        : {};

    const updated = await tx
      .update(page)
      .set({
        forceTheme: input.forceTheme,
        configuration: {
          ...currentConfiguration,
          theme: input.configuration.theme,
        },
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageCustomTheme(args: {
  ctx: ServiceContext;
  input: UpdatePageCustomThemeInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageCustomThemeInput.parse(args.input);

  if (!ctx.workspace.limits["custom-theme"]) {
    throw new LimitExceededError("custom-theme", 0);
  }

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const updated = await tx
      .update(page)
      .set({ customTheme: input.customTheme, updatedAt: new Date() })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageLinks(args: {
  ctx: ServiceContext;
  input: UpdatePageLinksInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageLinksInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(page)
      .set({
        homepageUrl: input.homepageUrl,
        contactUrl: input.contactUrl,
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageLocales(args: {
  ctx: ServiceContext;
  input: UpdatePageLocalesInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageLocalesInput.parse(args.input);

  // English only stays open to every plan, so a page can always be set back to it
  const englishOnly = input.defaultLocale === "en" && input.locales === null;
  if (!englishOnly && !ctx.workspace.limits.i18n) {
    throw new LimitExceededError("i18n", 0);
  }

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const updated = await tx
      .update(page)
      .set({
        defaultLocale: input.defaultLocale,
        locales: input.locales,
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageTimezone(args: {
  ctx: ServiceContext;
  input: UpdatePageTimezoneInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageTimezoneInput.parse(args.input);

  // UTC stays open to every plan, so a page can always be set back to it
  if (input.defaultTimezone !== "UTC" && !ctx.workspace.limits.timezone) {
    throw new LimitExceededError("timezone", 0);
  }

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const updated = await tx
      .update(page)
      .set({ defaultTimezone: input.defaultTimezone, updatedAt: new Date() })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageSubscriptionChannels(args: {
  ctx: ServiceContext;
  input: UpdatePageSubscriptionChannelsInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageSubscriptionChannelsInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const updated = await tx
      .update(page)
      .set({
        subscriptionChannels: input.subscriptionChannels,
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}

export async function updatePageConfiguration(args: {
  ctx: ServiceContext;
  input: UpdatePageConfigurationInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = UpdatePageConfigurationInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const currentConfiguration =
      typeof existing.configuration === "object" &&
      existing.configuration !== null
        ? (existing.configuration as Record<string, unknown>)
        : {};

    const updated = await tx
      .update(page)
      .set({
        configuration: {
          ...currentConfiguration,
          ...Object.fromEntries(
            Object.entries(input.configuration ?? {}).filter(
              ([, value]) => value !== undefined,
            ),
          ),
        },
        updatedAt: new Date(),
      })
      .where(eq(page.id, existing.id))
      .returning()
      .get();

    await emitAudit(tx, ctx, {
      action: "page.update",
      entityType: "page",
      entityId: existing.id,
      before: existing,
      after: updated,
    });
    await emitEvent(tx, ctx, {
      type: "status_page.updated",
      data: { status_page: String(existing.id) },
    });
  });
}
