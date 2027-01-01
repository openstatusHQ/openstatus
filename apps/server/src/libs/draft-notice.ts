import type { ServiceContext } from "@openstatus/services";
import { announceDraftForReview } from "@openstatus/services/draft";
import { resolveDashboardUrl } from "@openstatus/services/incident";
import { WebClient } from "@slack/web-api";

import { env } from "@/env";
import { runInBackground } from "@/libs/background";

const DASHBOARD_URL = resolveDashboardUrl({
  nodeEnv: env.NODE_ENV,
  override: env.DASHBOARD_URL,
});

/**
 * After the response: if a credential's draft belongs to an open incident,
 * its Slack channel gets a link to the review screen. The Slack agent posts
 * the draft's card itself and does not come through here.
 */
export function announceDraftInBackground(
  ctx: ServiceContext,
  draft: { id: number },
): void {
  runInBackground(
    "draft review notice",
    async () => {
      await announceDraftForReview({
        ctx,
        draft,
        clientFor: (token) => new WebClient(token),
        dashboardUrl: DASHBOARD_URL,
      });
    },
    { draftId: draft.id },
  );
}

/** The draft in a registry tool's result, when the call was stored and not run. */
export function draftIdOf(value: unknown): number | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("state" in value) || value.state !== "draft") return null;
  if (!("draft" in value)) return null;
  const { draft } = value;
  if (typeof draft !== "object" || draft === null || !("id" in draft)) {
    return null;
  }
  return typeof draft.id === "number" ? draft.id : null;
}
