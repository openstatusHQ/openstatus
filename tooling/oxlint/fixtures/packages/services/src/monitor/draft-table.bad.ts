import { draft, monitor } from "@openstatus/db/src/schema"; // expect: draft-table-stays-in-draft-services
import { draft as draftTable } from "@openstatus/db/src/schema/drafts"; // expect: draft-table-stays-in-draft-services

export const tables = [draft, draftTable, monitor];
