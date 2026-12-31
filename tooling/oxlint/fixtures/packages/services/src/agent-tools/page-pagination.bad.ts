import { z } from "zod";

export const ListThingsInput = z.object({
  cursor: z.number().int().optional(), // expect: agent-tools-page-pagination
  limit: z.number().int().default(50),
});

export const ListThingsOutput = z.object({
  items: z.array(z.string()),
  nextCursor: z.number().int().nullable(), // expect: agent-tools-page-pagination
});

export const ListOthersInput = ListThingsInput.extend({
  offset: z.number().int().default(0), // expect: agent-tools-page-pagination
});

export const ListOthersOutput = z.object({
  items: z.array(z.string()),
  hasMore: z.boolean(), // expect: agent-tools-page-pagination
});
