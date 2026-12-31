import type { ServiceContext } from "../context";
import { addMaintenanceUpdate as runAddMaintenanceUpdate } from "../maintenance/add-update";
import { createMaintenance as runCreateMaintenance } from "../maintenance/create";
import { notifyMaintenance } from "../maintenance/notify";
import {
  AddMaintenanceUpdateInput,
  CreateMaintenanceInput,
  UpdateMaintenanceInput,
} from "../maintenance/schemas";
import { updateMaintenance as runUpdateMaintenance } from "../maintenance/update";
import { addStatusReportUpdate as runAddStatusReportUpdate } from "../status-report/add-update";
import { createStatusReport as runCreateStatusReport } from "../status-report/create";
import { notifyStatusReport } from "../status-report/notify";
import { resolveStatusReport as runResolveStatusReport } from "../status-report/resolve";
import {
  AddStatusReportUpdateInput,
  CreateStatusReportInput,
  ResolveStatusReportInput,
  UpdateStatusReportInput,
} from "../status-report/schemas";
import { updateStatusReport as runUpdateStatusReport } from "../status-report/update";
import { defineDraftable } from "./define";
import { draftable } from "./draftable";

/**
 * Every draftable verb. Adding one is a registration here and its row in
 * `docs/DRAFTS.md`; adapters import it only through `draftable()`.
 */

const edited = (fields: Record<string, unknown>) => {
  const names = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name);
  return names.length > 0 ? `Changes ${names.join(", ")}.` : "No changes.";
};

const notifyReportUpdate = (
  ctx: ServiceContext,
  statusReportUpdateId: number,
) => notifyStatusReport({ ctx, input: { statusReportUpdateId } });
const notifyMaintenanceUpdate = (
  ctx: ServiceContext,
  maintenanceUpdateId: number,
) => notifyMaintenance({ ctx, input: { maintenanceUpdateId } });

const statusReportCreate = defineDraftable({
  verb: "statusReport.create",
  group: "incidents",
  schema: CreateStatusReportInput,
  run: runCreateStatusReport,
  subject: null,
  result: { type: "status_report", id: (output) => output.statusReport.id },
  notify: ({ ctx, output }) => notifyReportUpdate(ctx, output.initialUpdate.id),
  summarize: (input) => ({ title: input.title, text: input.message }),
  ttl: { hours: 24 },
});

const statusReportAddUpdate = defineDraftable({
  verb: "statusReport.addUpdate",
  group: "incidents",
  schema: AddStatusReportUpdateInput,
  run: runAddStatusReportUpdate,
  subject: { type: "status_report", field: "statusReportId" },
  notify: ({ ctx, output }) =>
    notifyReportUpdate(ctx, output.statusReportUpdate.id),
  summarize: (input) => ({
    title: `Status report update: ${input.status}`,
    text: input.message,
  }),
  ttl: { hours: 24 },
});

const statusReportResolve = defineDraftable({
  verb: "statusReport.resolve",
  group: "incidents",
  schema: ResolveStatusReportInput,
  run: runResolveStatusReport,
  subject: { type: "status_report", field: "statusReportId" },
  notify: ({ ctx, output }) =>
    notifyReportUpdate(ctx, output.statusReportUpdate.id),
  summarize: (input) => ({
    title: "Resolve status report",
    text: input.message,
  }),
  ttl: { hours: 24 },
});

const statusReportUpdate = defineDraftable({
  verb: "statusReport.update",
  group: "incidents",
  schema: UpdateStatusReportInput,
  run: runUpdateStatusReport,
  subject: { type: "status_report", field: "id" },
  summarize: ({ id: _id, ...fields }) => ({
    title: fields.title ?? "Edit status report",
    text: edited(fields),
  }),
  ttl: { hours: 24 },
});

const maintenanceCreate = defineDraftable({
  verb: "maintenance.create",
  group: "incidents",
  schema: CreateMaintenanceInput,
  run: runCreateMaintenance,
  subject: null,
  result: { type: "maintenance", id: (output) => output.maintenance.id },
  notify: ({ ctx, output }) =>
    notifyMaintenanceUpdate(ctx, output.initialUpdate.id),
  summarize: (input) => ({ title: input.title, text: input.message }),
  // A maintenance notice is worth nothing once its window has started.
  ttl: (input) => input.from,
});

const maintenanceAddUpdate = defineDraftable({
  verb: "maintenance.addUpdate",
  group: "incidents",
  schema: AddMaintenanceUpdateInput,
  run: runAddMaintenanceUpdate,
  subject: { type: "maintenance", field: "maintenanceId" },
  notify: ({ ctx, output }) => notifyMaintenanceUpdate(ctx, output.id),
  summarize: (input) => ({ title: "Maintenance update", text: input.message }),
  ttl: { hours: 24 },
});

const maintenanceUpdate = defineDraftable({
  verb: "maintenance.update",
  group: "incidents",
  schema: UpdateMaintenanceInput,
  run: runUpdateMaintenance,
  subject: { type: "maintenance", field: "id" },
  summarize: ({ id: _id, ...fields }) => ({
    title: fields.title ?? "Edit maintenance",
    text: fields.message ?? edited(fields),
  }),
  ttl: { hours: 24 },
});

export const createStatusReport = draftable(statusReportCreate);
export const addStatusReportUpdate = draftable(statusReportAddUpdate);
export const resolveStatusReport = draftable(statusReportResolve);
export const updateStatusReport = draftable(statusReportUpdate);
export const createMaintenance = draftable(maintenanceCreate);
export const addMaintenanceUpdate = draftable(maintenanceAddUpdate);
export const updateMaintenance = draftable(maintenanceUpdate);
