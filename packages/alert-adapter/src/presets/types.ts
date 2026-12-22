import type { AlertSourceDecode } from "@openstatus/db/src/schema/alerts/constants";
import type { AlertSourceMapping } from "@openstatus/db/src/schema/alerts/mapping";
import type { AlertSourceVerify } from "@openstatus/db/src/schema/alerts/native";

export type AlertSourcePreset = {
  kind: string;
  label: string;
  verify: AlertSourceVerify;
  decode: AlertSourceDecode;
  /** null: the user writes one (webhook). */
  mapping: AlertSourceMapping | null;
  expireAfterMinutes: number | null;
  deliveryIdHeader: string | null;
  fixture: { headers: Record<string, string>; body: string };
  /** Markdown. */
  setup: string;
};

export type AlertSourcePresetConfig = Omit<
  AlertSourcePreset,
  "fixture" | "setup"
>;
