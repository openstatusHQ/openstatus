import type { AlertSourcePresetConfig } from "../types";

export const config: AlertSourcePresetConfig = {
  kind: "alertmanager",
  label: "Alertmanager",
  verify: { mode: "header", header: "authorization", prefix: "Bearer " },
  decode: "json",
  mapping: {
    iterate: "body.alerts",
    fields: {
      dedupKey: { path: "item.fingerprint" },
      action: {
        path: "item.status",
        map: { firing: "trigger", resolved: "resolve" },
      },
      title: { template: "{{ item.labels.alertname }}" },
      severity: {
        path: "item.labels.severity",
        map: {
          critical: "critical",
          warning: "minor",
          info: "info",
          none: "ignore",
        },
        default: "minor",
      },
      description: { path: "item.annotations.description" },
      sourceUrl: { path: "item.generatorURL" },
      labels: { path: "item.labels" },
    },
  },
  expireAfterMinutes: null,
  deliveryIdHeader: null,
};
