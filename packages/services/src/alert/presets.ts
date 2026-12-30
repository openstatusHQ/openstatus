import { listPresets } from "@openstatus/alert-adapter";
import type { AlertSourceMapping } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { requireFeature } from "../features";

export type AlertSourcePresetSummary = {
  kind: string;
  label: string;
  /** Markdown. */
  setup: string;
  fixture: { headers: Record<string, string>; body: string };
  mapping: AlertSourceMapping | null;
};

/** The kinds a source can be created from, with their setup copy and sample. */
export async function listAlertSourcePresets(args: {
  ctx: ServiceContext;
}): Promise<AlertSourcePresetSummary[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  return listPresets().map((p) => ({
    kind: p.kind,
    label: p.label,
    setup: p.setup,
    fixture: p.fixture,
    mapping: p.mapping,
  }));
}
