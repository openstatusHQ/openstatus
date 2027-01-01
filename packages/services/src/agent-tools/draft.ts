import { draftEntityType, draftStatus } from "@openstatus/db/src/schema";
import { z } from "zod";

import {
  discardDraft,
  getDraft,
  listDrafts,
  publishDraft,
  updateDraft,
} from "../draft";
import { draftToolOutput, toDraftToolOutput } from "./draft-output";
import type { AgentTool } from "./types";

const PER_PAGE_DEFAULT = 50;
const PER_PAGE_MAX = 200;

const draftId = z
  .number()
  .int()
  .describe(
    "Draft id, from list_drafts or from a write tool's result with state: draft. Never guess.",
  );

const ListDraftsInputShape = z.object({
  statuses: z
    .array(z.enum(draftStatus))
    .optional()
    .describe(
      "Statuses to include. Defaults to pending: the drafts still waiting for a person, expired ones among them.",
    ),
  subjectType: z
    .enum(draftEntityType)
    .optional()
    .describe("Only drafts that act on this kind of row."),
  subjectId: z
    .number()
    .int()
    .optional()
    .describe("Only drafts that act on the row with this id."),
  page: z.number().int().min(1).default(1).describe("1-based page number."),
  perPage: z
    .number()
    .int()
    .min(1)
    .max(PER_PAGE_MAX)
    .default(PER_PAGE_DEFAULT)
    .describe(
      `Items per page (default ${PER_PAGE_DEFAULT}, max ${PER_PAGE_MAX}).`,
    ),
});

const ListDraftsOutput = z.object({
  items: z.array(draftToolOutput),
  pagination: z.object({
    page: z.number().int(),
    perPage: z.number().int(),
    totalSize: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export const listDraftsTool: AgentTool<
  z.infer<typeof ListDraftsInputShape>,
  z.infer<typeof ListDraftsOutput>
> = {
  name: "list_drafts",
  description:
    "List drafts: changes to status reports and maintenances that were saved for review and are NOT public. A draft holds one write call (its `verb`) and its input, and becomes public only when a person or a credential with write access publishes it. Newest first. Use it to find a draft's id, to see what is waiting for review, and to check whether a row already has drafts on it (`subjectType` + `subjectId`). Read one in full with get_draft.",
  scope: "incidents:draft",
  destructive: false,
  inputSchema: ListDraftsInputShape,
  outputSchema: ListDraftsOutput,
  async run({ ctx, input }) {
    const { page, perPage } = input;
    const result = await listDrafts({
      ctx,
      input: {
        statuses: input.statuses ?? ["pending"],
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        limit: perPage,
        offset: (page - 1) * perPage,
      },
    });
    return {
      items: result.items.map(toDraftToolOutput),
      pagination: {
        page,
        perPage,
        totalSize: result.totalSize,
        totalPages: Math.max(1, Math.ceil(result.totalSize / perPage)),
      },
    };
  },
};

const GetDraftInputShape = z.object({ draftId });

const GetDraftOutput = draftToolOutput.extend({
  input: z
    .record(z.string(), z.unknown())
    .describe(
      "The stored input of the write call the draft holds. Send it back whole, with your changes, to update_draft.",
    ),
  draftedBy: z.enum(["agent", "user"]),
  subjectType: z.enum(draftEntityType).nullable(),
  subjectId: z.number().int().nullable(),
  resultType: z.enum(draftEntityType).nullable(),
  resultId: z
    .number()
    .int()
    .nullable()
    .describe("The row the draft created, once it is published."),
});

export const getDraftTool: AgentTool<
  z.infer<typeof GetDraftInputShape>,
  z.infer<typeof GetDraftOutput>
> = {
  name: "get_draft",
  description:
    "Get one draft with its full stored input. Call it before `update_draft`, which replaces the whole input.",
  scope: "incidents:draft",
  destructive: false,
  inputSchema: GetDraftInputShape,
  outputSchema: GetDraftOutput,
  async run({ ctx, input }) {
    const row = await getDraft({ ctx, input: { id: input.draftId } });
    return {
      ...toDraftToolOutput(row),
      input: row.input,
      draftedBy: row.draftedBy,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      resultType: row.resultType,
      resultId: row.resultId,
    };
  },
};

const UpdateDraftInputShape = z
  .object({
    draftId,
    input: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        "Replaces the draft's whole stored input: read it with get_draft, change what you need, send all of it. It is validated as the write call the draft holds. The row a draft acts on cannot be changed.",
      ),
    expiresAt: z.iso
      .datetime()
      .optional()
      .describe(
        "Until when the draft may be published, ISO 8601. In the future, and at most 30 days after the draft was saved.",
      ),
    version: z
      .string()
      .max(64)
      .optional()
      .describe(
        "The `version` of the draft you read with `get_draft`. The edit is refused when someone edited the draft since, so their edit is not lost: read it again.",
      ),
    subjectReviewed: z
      .boolean()
      .optional()
      .describe(
        "true = the row this draft acts on changed after the draft was saved, you read that row as it is now, and the draft still fits. Restarts the stale check so the draft can be published. Needs write access, and is refused in a chat or Slack turn: a person confirms it in the dashboard.",
      ),
  })
  .refine(
    (v) =>
      v.input !== undefined ||
      v.expiresAt !== undefined ||
      v.subjectReviewed === true,
    { error: "Send input, expiresAt or subjectReviewed." },
  );

export const updateDraftTool: AgentTool<
  z.infer<typeof UpdateDraftInputShape>,
  z.infer<typeof draftToolOutput>
> = {
  name: "update_draft",
  description:
    "Edit a pending draft: replace its stored input (read it with `get_draft` first and send all of it), or set until when it may be published. Nothing becomes public; the draft stays a draft. An edit does not restart the stale check; `subjectReviewed` does. Audit-logged.",
  scope: "incidents:draft",
  destructive: false,
  inputSchema: UpdateDraftInputShape,
  outputSchema: draftToolOutput,
  async run({ ctx, input }) {
    const row = await updateDraft({
      ctx,
      input: {
        id: input.draftId,
        input: input.input,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
        subjectReviewed: input.subjectReviewed,
        version: input.version,
      },
    });
    return toDraftToolOutput(row);
  },
};

const DiscardDraftInputShape = z.object({ draftId });

export const discardDraftTool: AgentTool<
  z.infer<typeof DiscardDraftInputShape>,
  z.infer<typeof draftToolOutput>
> = {
  name: "discard_draft",
  description:
    "Discard a pending draft. Nothing public ever existed, so nothing is undone and nobody is notified, but the draft cannot be brought back. To change a draft instead, use `update_draft`. Audit-logged.",
  scope: "incidents:draft",
  destructive: true,
  inputSchema: DiscardDraftInputShape,
  outputSchema: draftToolOutput,
  approval: {
    summarize: (input) => ({
      title: "Discard Draft",
      lines: [{ label: "Draft", value: `#${input.draftId}` }],
    }),
    verb: "discarded",
  },
  async run({ ctx, input }) {
    const row = await discardDraft({ ctx, input: { id: input.draftId } });
    return toDraftToolOutput(row);
  },
};

const PublishDraftInputShape = z.object({
  draftId,
  notify: z
    .boolean()
    .optional()
    .describe(
      "Whether to notify subscribers of this draft's change. Left out, the suggestion stored in the draft stands. No retroactive notify.",
    ),
  version: z
    .string()
    .max(64)
    .optional()
    .describe(
      "The `version` of the draft you read with `get_draft`. Publishing is refused when the draft was edited since.",
    ),
});

const PublishDraftOutput = z.object({
  draft: draftToolOutput,
  resultType: z.enum(draftEntityType).nullable(),
  resultId: z
    .number()
    .int()
    .nullable()
    .describe(
      "The row a creating draft made: a status report or a maintenance.",
    ),
  notified: z.boolean(),
});

export const publishDraftTool: AgentTool<
  z.infer<typeof PublishDraftInputShape>,
  z.infer<typeof PublishDraftOutput>
> = {
  name: "publish_draft",
  description:
    "Publish a pending draft: make the change it holds, exactly as the write call would have. PUBLIC, AUDIT-LOGGED, AND POTENTIALLY NOTIFIES SUBSCRIBERS — irreversible side effects. Needs write access; a credential with draft access cannot call it. Refused when the draft has expired, when it was edited after the `version` you pass, or when the row it acts on changed after the draft was saved: read that row and the draft again, call `update_draft` with `subjectReviewed: true` if the draft still fits, then publish.",
  scope: "incidents:write",
  destructive: true,
  agentTurn: false,
  inputSchema: PublishDraftInputShape,
  outputSchema: PublishDraftOutput,
  approval: {
    summarize: (input) => ({
      title: "Publish Draft",
      lines: [{ label: "Draft", value: `#${input.draftId}` }],
    }),
    verb: "published",
  },
  async run({ ctx, input }) {
    const published = await publishDraft({
      ctx,
      input: {
        id: input.draftId,
        notify: input.notify,
        version: input.version,
      },
    });
    return {
      draft: toDraftToolOutput(published.draft),
      resultType: published.draft.resultType,
      resultId: published.draft.resultId,
      notified: published.notified,
    };
  },
};
