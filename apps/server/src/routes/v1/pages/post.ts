import { createRoute } from "@hono/zod-openapi";
import { Events } from "@openstatus/analytics";
import { and, eq, inArray, isNull, sql } from "@openstatus/db";
import { db } from "@openstatus/db/src/db";
import {
  monitor,
  page,
  pageComponent,
  subdomainSafeList,
} from "@openstatus/db/src/schema";
import { ConflictError } from "@openstatus/services";
import { assertCustomDomainAvailable } from "@openstatus/services/page";

import { OpenStatusApiError, openApiErrorResponses } from "@/libs/errors";
import { trackMiddleware } from "@/libs/middlewares";

import { isNumberArray } from "../utils";
import type { pagesApi } from "./index";
import { CreatePageSchema, PageSchema, transformPageData } from "./schema";

const postRoute = createRoute({
  method: "post",
  tags: ["page"],
  summary: "Create a status page",
  path: "/",
  middleware: [trackMiddleware(Events.CreatePage, ["slug"])],
  request: {
    body: {
      description: "The status page to create",
      content: {
        "application/json": {
          schema: CreatePageSchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: PageSchema,
        },
      },
      description: "Get an Status page",
    },
    ...openApiErrorResponses,
  },
});

export function registerPostPage(api: typeof pagesApi) {
  return api.openapi(postRoute, async (c) => {
    const workspaceId = c.get("workspace").id;
    const limits = c.get("workspace").limits;
    const input = c.req.valid("json");

    if (input.customDomain && !limits["custom-domain"]) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for custom domains",
      });
    }

    if (input.customDomain?.toLowerCase().includes("openstatus")) {
      throw new OpenStatusApiError({
        code: "BAD_REQUEST",
        message: "Domain cannot contain 'openstatus'",
      });
    }

    try {
      await assertCustomDomainAvailable({
        tx: db,
        customDomain: input.customDomain,
      });
    } catch (err) {
      if (err instanceof ConflictError) {
        throw new OpenStatusApiError({
          code: "CONFLICT",
          message: err.message,
        });
      }
      throw err;
    }

    if (
      !limits["password-protection"] &&
      (input?.passwordProtected || input?.password)
    ) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for password protection",
      });
    }

    if (
      !limits["password-protection"] &&
      (input?.accessType === "password" || input?.password)
    ) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for password protection",
      });
    }

    if (
      !limits["email-domain-protection"] &&
      (input?.accessType === "email-domain" || input?.authEmailDomains?.length)
    ) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for email domain protection",
      });
    }

    const count = (
      await db
        .select({ count: sql<number>`count(*)` })
        .from(page)
        .where(eq(page.workspaceId, workspaceId))
        .all()
    )[0].count;

    if (count >= limits["status-pages"]) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for more status pages",
      });
    }

    if (subdomainSafeList.includes(input.slug)) {
      throw new OpenStatusApiError({
        code: "BAD_REQUEST",
        message: "Slug is reserved",
      });
    }

    const countSlug = (
      await db
        .select({ count: sql<number>`count(*)` })
        .from(page)
        .where(eq(page.slug, input.slug))
        .all()
    )[0].count;

    if (countSlug > 0) {
      throw new OpenStatusApiError({
        code: "BAD_REQUEST",
        message: "Slug has to be unique and has already been taken",
      });
    }

    const { monitors, ...rest } = input;

    const monitorIds = monitors
      ? isNumberArray(monitors)
        ? monitors
        : monitors.map((m) => m.monitorId)
      : [];

    const monitorsData = monitors?.length
      ? await db
          .select()
          .from(monitor)
          .where(
            and(
              inArray(monitor.id, monitorIds),
              eq(monitor.workspaceId, workspaceId),
              isNull(monitor.deletedAt),
            ),
          )
          .all()
      : [];

    if (monitors?.length) {
      if (monitorsData.length !== monitors.length) {
        throw new OpenStatusApiError({
          code: "BAD_REQUEST",
          message: `Some of the monitors ${monitorIds.join(", ")} not found`,
        });
      }
    }

    const monitorsById = new Map(monitorsData.map((m) => [m.id, m]));

    const _page = await db
      .insert(page)
      .values({
        ...rest,
        workspaceId: workspaceId,
        customDomain: rest.customDomain ?? "", // TODO  : make database migration to allow null
        accessType:
          rest.accessType ?? (rest.passwordProtected ? "password" : "public"),
        authEmailDomains: rest.authEmailDomains?.join(","),
      })
      .returning()
      .get();

    // TODO: missing order
    if (monitors?.length) {
      for (const [index, m] of monitors.entries()) {
        const values = typeof m === "number" ? { monitorId: m } : m;

        const _monitor = monitorsById.get(values.monitorId);

        if (!_monitor) {
          throw new OpenStatusApiError({
            code: "BAD_REQUEST",
            message: `Monitor ${values.monitorId} not found`,
          });
        }

        // Insert to pageComponent (primary table)
        await db
          .insert(pageComponent)
          .values({
            workspaceId: _page.workspaceId,
            pageId: _page.id,
            type: "monitor",
            monitorId: values.monitorId,
            name: _monitor.externalName || _monitor.name,
            order: "order" in values ? values.order : index,
            groupId: null,
            groupOrder: 0,
          })
          .run();
      }
    }
    const data = transformPageData(PageSchema.parse(_page));
    return c.json(data, 200);
  });
}
