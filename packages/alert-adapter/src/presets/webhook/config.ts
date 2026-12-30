import type { AlertSourcePresetConfig } from "../types";

export const config: AlertSourcePresetConfig = {
  kind: "webhook",
  label: "Webhook",
  verify: { mode: "token" },
  decode: "json",
  mapping: null,
  expireAfterMinutes: null,
  deliveryIdHeader: null,
};
