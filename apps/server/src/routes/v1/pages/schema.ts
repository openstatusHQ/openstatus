import { z } from "@hono/zod-openapi";
import { pageAccessTypes } from "@openstatus/db/src/schema";

export const ParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .openapi({
      param: {
        name: "id",
        in: "path",
      },
      description: "The id of the page",
      example: "1",
    }),
});

export const PageSchema = z
  .object({
    id: z.number().openapi({
      description: "The id of the page",
      example: 1,
    }),
    title: z.string().openapi({
      description: "The title of the page",
      example: "My Page",
    }),
    description: z.string().openapi({
      description: "The description of the page",
      example: "My awesome status page",
    }),
    slug: z.string().openapi({
      description: "The slug of the page",
      example: "my-page",
    }),
    // REMINDER: needs to be configured on Dashboard UI
    customDomain: z
      .string()
      .transform((val) => (val ? val : undefined))
      .nullish()
      .openapi({
        description:
          "The custom domain of the page. To be configured within the dashboard.",
        example: "status.acme.com",
      }),
    icon: z
      .url()
      .or(z.literal(""))
      .transform((val) => (val ? val : undefined))
      .nullish()
      .openapi({
        description: "The icon of the page",
        example: "https://example.com/icon.png",
      }),
    passwordProtected: z
      .boolean()
      .openapi({
        description:
          "Deprecated in favor of `accessType`. Used to set the password protection type. Returns true if `accessType` is set to 'password' and false otherwise.",
        example: true,
        deprecated: true,
      })
      .prefault(false),
    accessType: z.enum(pageAccessTypes).default("public").openapi({
      description: "The access type of the page",
      example: "public",
    }),
    password: z.string().optional().nullish().openapi({
      description: "Your password to protect the page from the public",
      example: "hidden-password",
    }),
    authEmailDomains: z
      .preprocess((val) => {
        let parsedDomains: Array<unknown> = [];
        if (!val) return parsedDomains;
        if (Array.isArray(val)) {
          parsedDomains = val;
        }
        if (String(val).length > 0) {
          parsedDomains = String(val).split(",");
        }
        return parsedDomains;
      }, z.array(z.string()))
      .optional()
      .nullish()
      .openapi({
        description: "The email domains of the page",
        example: ["example.com", "example.org"],
      }),
    showMonitorValues: z
      .boolean()
      .optional()
      .nullish()
      .openapi({
        description:
          "Displays the total and failed request numbers for each monitor. Deprecated and will be removed in the future in favor for `configuration` property.",
        example: true,
        deprecated: true,
      })
      .prefault(true),
    monitors: z
      .array(z.number())
      .openapi({
        description:
          "The monitors of the page as an array of ids. We recommend using the object format to include the order.",
        deprecated: true,
        example: [1, 2],
      })
      .or(
        z
          .array(z.object({ monitorId: z.number(), order: z.number() }))
          .openapi({
            description: "The monitor as object allowing to pass id and order",
            example: [
              { monitorId: 1, order: 0 },
              { monitorId: 2, order: 1 },
            ],
          }),
      )
      .optional(),
  })
  .openapi("Page");

export type PageSchema = z.infer<typeof PageSchema>;

// v1 has no field for the allowed ip ranges, so it cannot set "ip-restriction".
const writableAccessType = z
  .enum(pageAccessTypes)
  .exclude(["ip-restriction"])
  .openapi({
    description: "The access type of the page",
    example: "public",
  });

export const CreatePageSchema = PageSchema.omit({ id: true }).extend({
  accessType: writableAccessType.default("public"),
});

// `.partial()` keeps defaults, which would overwrite the stored values of
// omitted fields.
export const UpdatePageSchema = PageSchema.omit({ id: true })
  .extend({
    accessType: writableAccessType,
    passwordProtected: PageSchema.shape.passwordProtected.unwrap(),
    showMonitorValues: PageSchema.shape.showMonitorValues.unwrap(),
  })
  .partial();

/**
 * Transforms page data to ensure passwordProtected reflects accessType
 * This should be used when parsing page data for responses
 *
 * NOTE: cannot be used in `PageSchema` because `.omit` is not supported otherwise
 */
export function transformPageData<
  T extends { accessType?: string; passwordProtected?: boolean },
>(data: T): T & { passwordProtected: boolean } {
  return {
    ...data,
    passwordProtected:
      data.accessType === "password" ? true : (data.passwordProtected ?? false),
  };
}
