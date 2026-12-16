import { createRoute } from "@hono/zod-openapi";
import { Events } from "@openstatus/analytics";
import { and, eq, isNull, sql } from "@openstatus/db";
import { db } from "@openstatus/db/src/db";
import { page, pageSubscriber } from "@openstatus/db/src/schema";
import { verifiedSenderDomain } from "@openstatus/db/src/schema/pages/constants";
import {
  PageSubscriptionEmail,
  sendEmail,
  statusPageSender,
} from "@openstatus/emails";

import { OpenStatusApiError, openApiErrorResponses } from "@/libs/errors";
import { trackMiddleware } from "@/libs/middlewares";

import type { pageSubscribersApi } from "./index";
import { PageSubscriberSchema, ParamsSchema } from "./schema";

const postRouteSubscriber = createRoute({
  method: "post",
  tags: ["page_subscriber"],
  summary: "Subscribe to a status page",
  path: "/{id}/update",
  middleware: [trackMiddleware(Events.SubscribePage)],
  description: "Add a subscriber to a status page", // TODO: how to define legacy routes
  request: {
    params: ParamsSchema,
    body: {
      description: "The subscriber payload",
      content: {
        "application/json": {
          schema: PageSubscriberSchema.pick({ email: true }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: PageSubscriberSchema,
        },
      },
      description: "The user has been subscribed",
    },
    ...openApiErrorResponses,
  },
});

export function registerPostPageSubscriber(api: typeof pageSubscribersApi) {
  return api.openapi(postRouteSubscriber, async (c) => {
    const workspaceId = c.get("workspace").id;
    const limits = c.get("workspace").limits;
    const input = c.req.valid("json");
    const { id } = c.req.valid("param");

    if (!limits["status-subscribers"]) {
      throw new OpenStatusApiError({
        code: "PAYMENT_REQUIRED",
        message: "Upgrade for status subscribers",
      });
    }

    const _page = await db
      .select()
      .from(page)
      .where(and(eq(page.id, Number(id)), eq(page.workspaceId, workspaceId)))
      .get();

    if (!_page) {
      throw new OpenStatusApiError({
        code: "NOT_FOUND",
        message: `Page ${id} not found`,
      });
    }

    const normalizedEmail = input.email.toLowerCase();

    const alreadySubscribed = await db
      .select()
      .from(pageSubscriber)
      .where(
        and(
          sql`LOWER(${pageSubscriber.email}) = ${normalizedEmail}`,
          eq(pageSubscriber.pageId, Number(id)),
          eq(pageSubscriber.channelType, "email"),
          isNull(pageSubscriber.unsubscribedAt),
        ),
      )
      .get();

    if (alreadySubscribed) {
      throw new OpenStatusApiError({
        code: "CONFLICT",
        message: `Email ${input.email} already subscribed`,
      });
    }

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);

    const _statusReportSubscriberUpdate = await db
      .insert(pageSubscriber)
      .values({
        pageId: _page.id,
        email: normalizedEmail,
        token,
        expiresAt,
      })
      .returning()
      .get();

    const link = `https://${_page.slug}.openstatus.dev/verify/${token}`;

    await sendEmail({
      react: PageSubscriptionEmail({
        link,
        page: _page.title,
      }),
      from: statusPageSender(_page.title, verifiedSenderDomain(_page)),
      to: [normalizedEmail],
      subject: `Confirm your subscription to ${_page.title}`,
    });

    const data = PageSubscriberSchema.parse(_statusReportSubscriberUpdate);

    return c.json(data, 200);
  });
}
