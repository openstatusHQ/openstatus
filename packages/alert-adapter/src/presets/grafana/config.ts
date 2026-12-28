import type { AlertSourcePresetConfig } from "../types";

export const config: AlertSourcePresetConfig = {
  kind: "grafana",
  label: "Grafana",
  verify: {
    mode: "hmac",
    header: "x-grafana-alerting-signature",
    encoding: "hex",
  },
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
      description: { path: "item.annotations.summary" },
      sourceUrl: { path: "item.generatorURL" },
      labels: { path: "item.labels" },
    },
  },
  expireAfterMinutes: null,
  deliveryIdHeader: null,
};
