import type { AlertSourcePresetConfig } from "../types";

export const config: AlertSourcePresetConfig = {
  kind: "sentry",
  label: "Sentry",
  verify: { mode: "hmac", header: "sentry-hook-signature", encoding: "hex" },
  decode: "json",
  mapping: {
    only: { path: "headers.sentry-hook-resource", equals: "event_alert" },
    fields: {
      dedupKey: { path: "body.data.event.issue_id" },
      action: { value: "trigger" },
      title: { path: "body.data.event.title" },
      severity: {
        path: "body.data.event.level",
        map: { fatal: "critical", error: "major", warning: "minor" },
        default: "info",
      },
      sourceUrl: { path: "body.data.event.web_url" },
    },
  },
  // Sentry issue alerts never send a resolve.
  expireAfterMinutes: 60,
  deliveryIdHeader: "request-id",
};
