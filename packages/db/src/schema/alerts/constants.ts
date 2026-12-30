import { incidentSeverity } from "../incidents/constants";

export const alertSourceStatus = ["active", "disabled"] as const;

/** How a request body is turned into a value the mapping reads. */
export const alertSourceDecode = ["json", "form"] as const;

/** How a request proves it comes from the sender; the URL token is always required. */
export const alertSourceVerifyMode = ["token", "header", "hmac"] as const;

export const alertSourceVerifyEncoding = ["hex", "base64"] as const;

export const alertEventStatus = [
  "accepted",
  "processed",
  "failed",
  "rejected",
] as const;

export const alertStatus = ["firing", "resolved"] as const;

/** The incident scale plus `info`. */
export const alertSeverity = [...incidentSeverity, "info"] as const;

/** A mapping value table entry with this value drops the item. */
export const ALERT_MAPPING_IGNORE = "ignore";

export const ALERT_DEDUP_KEY_MAX_CHARS = 255;
export const ALERT_TITLE_MAX_CHARS = 256;
export const ALERT_DESCRIPTION_MAX_CHARS = 4000;
export const ALERT_SOURCE_URL_MAX_CHARS = 2048;
export const ALERT_LABELS_MAX_ENTRIES = 50;
export const ALERT_LABEL_KEY_MAX_CHARS = 100;
export const ALERT_LABEL_VALUE_MAX_CHARS = 1000;
export const ALERT_EVENT_MAX_ITEMS = 100;
/** A mapping template, and each value substituted into it. */
export const ALERT_TEMPLATE_MAX_CHARS = 1000;

export type AlertSourceDecode = (typeof alertSourceDecode)[number];
export type AlertEventStatus = (typeof alertEventStatus)[number];
