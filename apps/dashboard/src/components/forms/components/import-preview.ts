import type { ImportSummary } from "@openstatus/importers/types";

/**
 * `errors` on a preview are mostly notes: skipped SMS or webhook subscribers,
 * a check frequency that will be adjusted, a plan limit that caps how many
 * rows get written. The import still runs and reports what it skipped. Only
 * a preview that failed outright (an unknown page id) has nothing to import.
 */
export function canImport(preview: ImportSummary | undefined): boolean {
  return preview != null && preview.status !== "failed";
}
