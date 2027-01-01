import type { MaintenanceUpdate } from "@openstatus/db/src/schema";
import { z } from "zod";

import { attributedUserSchema, toAgentUser } from "../attribution";
import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import {
  type CreateMaintenanceResult,
  type MaintenanceWithRelations,
  addMaintenanceUpdate,
  createMaintenance,
  deleteMaintenanceUpdate,
  getMaintenance,
  getMaintenanceUpdate,
  listMaintenances,
  notifyMaintenance,
  updateMaintenance,
  updateMaintenanceUpdate,
} from "../maintenance";
import { getMaintenanceInWorkspace } from "../maintenance/internal";
import { beforeSnapshot } from "./approval-before";
import { draftFlagShape, draftResult, draftableOutput } from "./draft-output";
import { playbookHint } from "./playbook-hint";
import type { AgentTool } from "./types";

const PER_PAGE_DEFAULT = 50;
const PER_PAGE_MAX = 200;

function formatMaintenanceDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

const ListMaintenancesInputShape = z.object({
  pageId: z
    .number()
    .int()
    .optional()
    .describe("If set, only maintenances attached to this page id."),
  page: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe("1-indexed page number (default 1)."),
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

const MaintenanceItemOutput = z.object({
  id: z.number().int(),
  title: z.string(),
  message: z.string(),
  from: z.string(),
  to: z.string(),
  pageId: z.number().int().nullable(),
  pageComponentIds: z.array(z.number().int()),
  updates: z.array(
    z.object({
      id: z.number().int(),
      message: z.string(),
      date: z.string(),
    }),
  ),
  createdBy: attributedUserSchema.nullable(),
  updatedBy: attributedUserSchema.nullable(),
});

function toMaintenanceItem(
  m: MaintenanceWithRelations,
): z.infer<typeof MaintenanceItemOutput> {
  return {
    id: m.id,
    title: m.title,
    message: m.message,
    from: m.from.toISOString(),
    to: m.to.toISOString(),
    pageId: m.pageId,
    pageComponentIds: m.pageComponentIds,
    updates: m.updates.map((u) => ({
      id: u.id,
      message: u.message,
      date: u.date.toISOString(),
    })),
    createdBy: toAgentUser(m.createdByUser),
    updatedBy: toAgentUser(m.updatedByUser),
  };
}

const ListMaintenancesOutput = z.object({
  items: z.array(MaintenanceItemOutput),
  pagination: z.object({
    page: z.number().int(),
    perPage: z.number().int(),
    totalSize: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export const listMaintenancesTool: AgentTool<
  z.infer<typeof ListMaintenancesInputShape>,
  z.infer<typeof ListMaintenancesOutput>
> = {
  name: "list_maintenances",
  description:
    "List maintenance windows in this workspace, newest first (optionally filtered by `pageId`). Returns timeline update ids so `update_maintenance_update` and `delete_maintenance_update` can target a specific entry; use `get_maintenance` for the full timeline. Paginated via `page` and `perPage`.",
  scope: "incidents:read",
  destructive: false,
  inputSchema: ListMaintenancesInputShape,
  outputSchema: ListMaintenancesOutput,
  async run({ ctx, input }) {
    const { pageId, page, perPage } = input;
    const result = await listMaintenances({
      ctx,
      input: {
        limit: perPage,
        offset: (page - 1) * perPage,
        pageId,
        order: "desc",
      },
    });
    return {
      items: result.items.map(toMaintenanceItem),
      pagination: {
        page,
        perPage,
        totalSize: result.totalSize,
        totalPages: Math.max(1, Math.ceil(result.totalSize / perPage)),
      },
    };
  },
};

// What each tool over a draftable verb returns once the change is live: from
// a direct call, and from a draft of it that a person published.
function createdMaintenanceOutput(
  result: CreateMaintenanceResult,
  notified: boolean,
) {
  const record = result.maintenance;
  return {
    state: "published" as const,
    id: record.id,
    title: record.title,
    from: record.from.toISOString(),
    to: record.to.toISOString(),
    pageId: record.pageId,
    notified,
  };
}

function addedMaintenanceUpdateOutput(
  update: MaintenanceUpdate,
  notified: boolean,
) {
  return {
    state: "published" as const,
    id: update.id,
    maintenanceId: update.maintenanceId,
    message: update.message,
    date: update.date.toISOString(),
    notified,
  };
}

async function updatedMaintenanceOutput(ctx: ServiceContext, id: number) {
  const m = await getMaintenance({ ctx, input: { id } });
  return { state: "published" as const, ...toMaintenanceItem(m) };
}

const GetMaintenanceInputShape = z.object({
  maintenanceId: z
    .number()
    .int()
    .describe("Maintenance id. Resolve via list_maintenances — never guess."),
});

export const getMaintenanceTool: AgentTool<
  z.infer<typeof GetMaintenanceInputShape>,
  z.infer<typeof MaintenanceItemOutput>
> = {
  name: "get_maintenance",
  description:
    "Get one maintenance window with its full timeline of updates (newest first) and affected component ids. Call before `update_maintenance` so you only send fields that change, and use its update ids for `update_maintenance_update` / `delete_maintenance_update`. Resolve `maintenanceId` via `list_maintenances`.",
  scope: "incidents:read",
  destructive: false,
  inputSchema: GetMaintenanceInputShape,
  outputSchema: MaintenanceItemOutput,
  async run({ ctx, input }) {
    const m = await getMaintenance({ ctx, input: { id: input.maintenanceId } });
    return toMaintenanceItem(m);
  },
};

const CreateMaintenanceInputShape = z.object({
  title: z.string().min(1).max(256).describe("Short, public-facing title."),
  message: z
    .string()
    .min(1)
    .describe(
      "Public message describing the work; posted as the first timeline update.",
    ),
  from: z.iso
    .datetime()
    .describe("Start time, ISO 8601 (e.g. 2026-04-30T14:00:00Z)."),
  to: z.iso
    .datetime()
    .describe("End time, ISO 8601. Must be strictly after `from`."),
  pageId: z
    .number()
    .int()
    .describe(
      "Status page to attach to. Resolve via list_status_pages — never guess.",
    ),
  pageComponentIds: z
    .array(z.number().int())
    .default([])
    .describe(
      "Optional component ids affected by the maintenance. Resolve via list_page_components({ pageId }) — never guess. Must belong to pageId.",
    ),
  notify: z
    .boolean()
    .describe(
      "Whether to dispatch subscriber notifications. No retroactive notify — false means subscribers will never hear about this window.",
    ),
  ...draftFlagShape,
});

const CreateMaintenanceOutput = draftableOutput(
  z.object({
    id: z.number().int(),
    title: z.string(),
    from: z.string(),
    to: z.string(),
    pageId: z.number().int().nullable(),
    notified: z.boolean(),
  }),
);

export const createMaintenanceTool: AgentTool<
  z.infer<typeof CreateMaintenanceInputShape>,
  z.infer<typeof CreateMaintenanceOutput>
> = {
  name: "create_maintenance",
  description:
    "Schedule a new maintenance window on a status page; use `update_maintenance` to change an existing window and `add_maintenance_update` to post progress. PUBLIC, AUDIT-LOGGED, AND POTENTIALLY NOTIFIES SUBSCRIBERS — irreversible side effects. Subscriber notifications dispatch as part of this call only — no retroactive notify. The maintenance row persists even if the notify dispatch fails; `notified` reports the actual outcome. `pageId` MUST come from `list_status_pages` — never guess. `pageComponentIds` (if supplied) MUST come from `list_page_components({ pageId })` and belong to the same page." +
    playbookHint("status-page"),
  scope: "incidents:draft",
  destructive: true,
  inputSchema: CreateMaintenanceInputShape,
  outputSchema: CreateMaintenanceOutput,
  approval: {
    extraFlags: [{ id: "notify", label: "Notify subscribers" }],
    applyFlags: (input, flags) => ({ ...input, notify: flags.notify ?? false }),
    summarize: (input) => ({
      title: `Schedule Maintenance: ${input.title}`,
      lines: [
        { label: "Title", value: input.title },
        {
          label: "Page ID",
          value: String(input.pageId),
          ref: { kind: "page", pageId: input.pageId },
        },
        { label: "From", value: formatMaintenanceDate(input.from) },
        { label: "To", value: formatMaintenanceDate(input.to) },
        ...(input.pageComponentIds?.length
          ? [
              {
                label: "Components",
                value: input.pageComponentIds.join(", "),
                ref: {
                  kind: "components" as const,
                  componentIds: input.pageComponentIds,
                },
              },
            ]
          : []),
        { label: "Message", value: input.message },
      ],
    }),
    verb: "scheduled",
  },
  draft: {
    verb: "maintenance.create",
    published: ({ result, notified }) =>
      createdMaintenanceOutput(result as CreateMaintenanceResult, notified),
  },
  async run({ ctx, input }) {
    const drafted = await createMaintenance({
      ctx,
      input: {
        title: input.title,
        message: input.message,
        from: new Date(input.from),
        to: new Date(input.to),
        pageId: input.pageId,
        pageComponentIds: input.pageComponentIds ?? [],
        notify: input.notify,
      },
      draft: input.draft === true,
    });
    if (drafted.state === "draft") return draftResult(drafted.draft);
    const { initialUpdate } = drafted.result;
    let notified = false;
    if (input.notify) {
      try {
        notified = await notifyMaintenance({
          ctx,
          input: { maintenanceUpdateId: initialUpdate.id },
        });
      } catch (err) {
        console.warn("notifyMaintenance failed after create_maintenance", err);
      }
    }
    return createdMaintenanceOutput(drafted.result, notified);
  },
};

const AddMaintenanceUpdateInputShape = z.object({
  maintenanceId: z
    .number()
    .int()
    .describe("Maintenance id from list_maintenances — never guess."),
  message: z.string().min(1).describe("Public update message."),
  date: z.iso
    .datetime()
    .optional()
    .describe("Update time in ISO 8601. Defaults to now."),
  notify: z
    .boolean()
    .describe("Whether to dispatch subscriber notifications for this update."),
  ...draftFlagShape,
});

const MaintenanceUpdateOutput = z.object({
  id: z.number().int(),
  maintenanceId: z.number().int(),
  message: z.string(),
  date: z.string(),
  notified: z.boolean().optional(),
});

const AddMaintenanceUpdateOutput = draftableOutput(MaintenanceUpdateOutput);

export const addMaintenanceUpdateTool: AgentTool<
  z.infer<typeof AddMaintenanceUpdateInputShape>,
  z.infer<typeof AddMaintenanceUpdateOutput>
> = {
  name: "add_maintenance_update",
  description:
    "Append a new public update to an existing maintenance. Use `update_maintenance_update` to edit an existing entry, `delete_maintenance_update` to remove one, and `update_maintenance` to change the window itself. PUBLIC, AUDIT-LOGGED, AND POTENTIALLY NOTIFIES SUBSCRIBERS. `maintenanceId` MUST come from `list_maintenances`. Subscriber notification is only available during this call." +
    playbookHint("status-page"),
  scope: "incidents:draft",
  destructive: true,
  inputSchema: AddMaintenanceUpdateInputShape,
  outputSchema: AddMaintenanceUpdateOutput,
  approval: {
    extraFlags: [{ id: "notify", label: "Notify subscribers" }],
    applyFlags: (input, flags) => ({ ...input, notify: flags.notify ?? false }),
    summarize: (input) => ({
      title: `Publish Maintenance Update #${input.maintenanceId}`,
      lines: [
        { label: "Maintenance ID", value: String(input.maintenanceId) },
        ...(input.date
          ? [{ label: "Date", value: formatMaintenanceDate(input.date) }]
          : []),
        { label: "Message", value: input.message },
      ],
    }),
    verb: "published",
  },
  draft: {
    verb: "maintenance.addUpdate",
    published: ({ result, notified }) =>
      addedMaintenanceUpdateOutput(result as MaintenanceUpdate, notified),
  },
  async run({ ctx, input }) {
    const drafted = await addMaintenanceUpdate({
      ctx,
      input: {
        maintenanceId: input.maintenanceId,
        message: input.message,
        date: input.date ? new Date(input.date) : undefined,
        notify: input.notify,
      },
      draft: input.draft === true,
    });
    if (drafted.state === "draft") return draftResult(drafted.draft);
    const update = drafted.result;
    let notified = false;
    if (input.notify) {
      try {
        notified = await notifyMaintenance({
          ctx,
          input: { maintenanceUpdateId: update.id },
        });
      } catch (err) {
        console.warn(
          "notifyMaintenance failed after add_maintenance_update",
          err,
        );
      }
    }
    return addedMaintenanceUpdateOutput(update, notified);
  },
};

const UpdateMaintenanceUpdateInputShape = z
  .object({
    id: z
      .number()
      .int()
      .describe(
        "Maintenance update id from list_maintenances (or create/add result) — never guess.",
      ),
    message: z
      .string()
      .min(1)
      .optional()
      .describe("Replacement public message."),
    date: z.iso.datetime().optional().describe("Replacement ISO 8601 date."),
  })
  .refine((input) => input.message !== undefined || input.date !== undefined, {
    message: "At least one field must be provided.",
  });

export const updateMaintenanceUpdateTool: AgentTool<
  z.infer<typeof UpdateMaintenanceUpdateInputShape>,
  z.infer<typeof MaintenanceUpdateOutput>
> = {
  name: "update_maintenance_update",
  description:
    "Edit an existing maintenance timeline entry (message or date). Use `add_maintenance_update` to append a new entry, `delete_maintenance_update` to remove one, and `update_maintenance` to change the window itself. PUBLIC and AUDIT-LOGGED. Does not notify subscribers. The update id MUST come from `list_maintenances`, `get_maintenance`, or a prior `add_maintenance_update` result — `create_maintenance` returns the maintenance id, not the update id." +
    playbookHint("status-page"),
  scope: "incidents:write",
  destructive: true,
  inputSchema: UpdateMaintenanceUpdateInputShape,
  outputSchema: MaintenanceUpdateOutput,
  approval: {
    loadBefore: {
      idField: "id",
      load: async ({ ctx, id }) => {
        requireScope(ctx, "incidents:read");
        const update = await getMaintenanceUpdate({ ctx, input: { id } });
        const m = await getMaintenanceInWorkspace({
          tx: getReadDb(ctx),
          id: update.maintenanceId,
          workspaceId: ctx.workspace.id,
        });
        return beforeSnapshot(m.title, {
          message: update.message,
          date: update.date,
        });
      },
    },
    summarize: (input) => ({
      title: `Edit Maintenance Update #${input.id}`,
      lines: [
        ...(input.date
          ? [{ label: "Date", value: formatMaintenanceDate(input.date) }]
          : []),
        ...(input.message ? [{ label: "Message", value: input.message }] : []),
      ],
    }),
    verb: "updated",
  },
  async run({ ctx, input }) {
    const update = await updateMaintenanceUpdate({
      ctx,
      input: {
        id: input.id,
        message: input.message,
        date: input.date ? new Date(input.date) : undefined,
      },
    });
    return {
      id: update.id,
      maintenanceId: update.maintenanceId,
      message: update.message,
      date: update.date.toISOString(),
    };
  },
};

const DeleteMaintenanceUpdateInputShape = z.object({
  id: z
    .number()
    .int()
    .describe(
      "Maintenance update id from list_maintenances (or create/add result) — never guess.",
    ),
});
const DeleteMaintenanceUpdateOutput = z.object({
  id: z.number().int(),
  success: z.boolean(),
});

export const deleteMaintenanceUpdateTool: AgentTool<
  z.infer<typeof DeleteMaintenanceUpdateInputShape>,
  z.infer<typeof DeleteMaintenanceUpdateOutput>
> = {
  name: "delete_maintenance_update",
  description:
    "Delete a maintenance timeline entry. Use `update_maintenance_update` to change one instead and `update_maintenance` to change the window itself. PUBLIC, AUDIT-LOGGED, AND IRREVERSIBLE. A maintenance must retain at least one update. The update id MUST come from `list_maintenances` (or a prior create/add result).",
  scope: "incidents:write",
  destructive: true,
  inputSchema: DeleteMaintenanceUpdateInputShape,
  outputSchema: DeleteMaintenanceUpdateOutput,
  approval: {
    summarize: (input) => ({
      title: `Delete Maintenance Update #${input.id}`,
      lines: [{ label: "Update ID", value: String(input.id) }],
    }),
    verb: "deleted",
  },
  async run({ ctx, input }) {
    await deleteMaintenanceUpdate({ ctx, input });
    return { id: input.id, success: true };
  },
};

const UpdateMaintenanceInputShape = z
  .object({
    maintenanceId: z
      .number()
      .int()
      .describe("Maintenance id. Resolve via list_maintenances — never guess."),
    title: z.string().trim().min(1).max(256).optional(),
    from: z.iso.datetime().optional().describe("New start time, ISO 8601."),
    to: z.iso
      .datetime()
      .optional()
      .describe("New end time, ISO 8601. Must stay after `from`."),
    pageComponentIds: z
      .array(z.number().int())
      .optional()
      .describe(
        "Replaces the affected components. Ids from list_page_components({ pageId }); [] clears them.",
      ),
    message: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Rewrites the NEWEST timeline entry in place. To add a new entry use add_maintenance_update instead.",
      ),
    ...draftFlagShape,
  })
  .refine(
    ({ maintenanceId: _id, draft: _draft, ...fields }) =>
      Object.values(fields).some((v) => v !== undefined),
    { message: "Send at least one field to change besides maintenanceId." },
  );

const UpdateMaintenanceOutput = draftableOutput(MaintenanceItemOutput);

export const updateMaintenanceTool: AgentTool<
  z.infer<typeof UpdateMaintenanceInputShape>,
  z.infer<typeof UpdateMaintenanceOutput>
> = {
  name: "update_maintenance",
  description:
    "Change a maintenance window: title, time range, affected components or the newest message. Use `add_maintenance_update` to append progress and `update_maintenance_update` / `delete_maintenance_update` for existing entries. PUBLIC and AUDIT-LOGGED; does not notify subscribers. Call `get_maintenance` first and send only the fields that change. `pageComponentIds` from another page in the workspace move the maintenance to that page; ids outside the workspace are rejected. `message` rewrites the newest timeline entry (it does not append — use `add_maintenance_update` for progress). `from` must stay before `to`." +
    playbookHint("status-page"),
  scope: "incidents:draft",
  destructive: true,
  inputSchema: UpdateMaintenanceInputShape,
  outputSchema: UpdateMaintenanceOutput,
  approval: {
    loadBefore: {
      idField: "maintenanceId",
      load: async ({ ctx, id }) => {
        requireScope(ctx, "incidents:read");
        const m = await getMaintenance({ ctx, input: { id } });
        return beforeSnapshot(m.title, {
          title: m.title,
          from: m.from,
          to: m.to,
          pageComponentIds: m.pageComponentIds,
          message: m.message,
        });
      },
    },
    summarize: (input) => ({
      title: `Update Maintenance #${input.maintenanceId}`,
      lines: [
        { label: "Maintenance ID", value: String(input.maintenanceId) },
        ...(input.title !== undefined
          ? [{ label: "Title", value: input.title }]
          : []),
        ...(input.from !== undefined
          ? [{ label: "From", value: formatMaintenanceDate(input.from) }]
          : []),
        ...(input.to !== undefined
          ? [{ label: "To", value: formatMaintenanceDate(input.to) }]
          : []),
        ...(input.pageComponentIds !== undefined
          ? [
              input.pageComponentIds.length
                ? {
                    label: "Components",
                    value: input.pageComponentIds.join(", "),
                    ref: {
                      kind: "components" as const,
                      componentIds: input.pageComponentIds,
                    },
                  }
                : { label: "Components", value: "(clear all)" },
            ]
          : []),
        ...(input.message !== undefined
          ? [{ label: "Message", value: input.message }]
          : []),
      ],
    }),
    verb: "updated",
  },
  draft: {
    verb: "maintenance.update",
    published: ({ ctx, result }) =>
      updatedMaintenanceOutput(ctx, (result as { id: number }).id),
  },
  async run({ ctx, input }) {
    const drafted = await updateMaintenance({
      ctx,
      input: {
        id: input.maintenanceId,
        title: input.title,
        from: input.from ? new Date(input.from) : undefined,
        to: input.to ? new Date(input.to) : undefined,
        pageComponentIds: input.pageComponentIds,
        message: input.message,
      },
      draft: input.draft === true,
    });
    if (drafted.state === "draft") return draftResult(drafted.draft);
    return updatedMaintenanceOutput(ctx, drafted.result.id);
  },
};
