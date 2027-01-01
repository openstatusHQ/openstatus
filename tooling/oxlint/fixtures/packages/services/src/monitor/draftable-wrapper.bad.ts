import { createStatusReport } from "../status-report/create"; // expect: services-draftable-through-wrapper
import {
  addMaintenanceUpdate, // expect: services-draftable-through-wrapper
  touchMaintenance,
} from "../maintenance/add-update";

export { updateStatusReport } from "../status-report/update"; // expect: services-draftable-through-wrapper

export const verbs = [
  createStatusReport,
  addMaintenanceUpdate,
  touchMaintenance,
];
