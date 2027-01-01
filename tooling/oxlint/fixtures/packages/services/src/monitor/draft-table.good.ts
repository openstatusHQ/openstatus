import { type Draft, monitor } from "@openstatus/db/src/schema";
import type { draft } from "@openstatus/db/src/schema/drafts";

export type Row = Draft | typeof draft;
export const tables = [monitor];
