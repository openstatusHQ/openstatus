import { createMaintenance } from "../draft/registry";
import { touchMaintenance } from "../maintenance/add-update";
import { createStatusReport } from "../status-report";
import type { CreateStatusReportResult } from "../status-report/create";
import { updateStatusReportUpdate } from "../status-report/update";

export type Result = CreateStatusReportResult;
export const verbs = [
  createMaintenance,
  createStatusReport,
  touchMaintenance,
  updateStatusReportUpdate,
];
