import { z } from "zod";

export const ListThingsInput = z.object({
  page: z.number().int().min(1).default(1),
  perPage: z.number().int().min(1).max(100).default(50),
});

export const ListThingsOutput = z.object({
  items: z.array(z.string()),
  pagination: z.object({
    page: z.number().int(),
    perPage: z.number().int(),
    totalSize: z.number().int(),
    totalPages: z.number().int(),
  }),
});

// The service underneath pages by offset; the tool's schema does not.
export function toServiceInput(page: number, perPage: number) {
  return { limit: perPage, offset: (page - 1) * perPage };
}
