import {
  ALERT_DESCRIPTION_MAX_CHARS,
  ALERT_EVENT_MAX_ITEMS,
  ALERT_LABEL_KEY_MAX_CHARS,
  ALERT_LABEL_VALUE_MAX_CHARS,
  ALERT_LABELS_MAX_ENTRIES,
  ALERT_MAPPING_IGNORE,
  ALERT_TEMPLATE_MAX_CHARS,
  ALERT_TITLE_MAX_CHARS,
} from "@openstatus/db/src/schema/alerts/constants";
import type {
  AlertSourceMapping,
  AlertSourceMappingField,
} from "@openstatus/db/src/schema/alerts/mapping";
import {
  type NativeAlert,
  alertSourceUrlSchema,
  nativeAlertSchema,
} from "@openstatus/db/src/schema/alerts/native";

import { AlertAdapterError } from "./error";

type Scope = { body: unknown; headers: Record<string, string>; item: unknown };

const IGNORED = Symbol("ignored");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolvePath(scope: Scope, path: string): unknown {
  const [root, ...rest] = path.split(".");
  // headers are stored lowercased
  const keys = root === "headers" ? rest.map((key) => key.toLowerCase()) : rest;
  let current: unknown =
    root === "body"
      ? scope.body
      : root === "headers"
        ? scope.headers
        : root === "item"
          ? scope.item
          : undefined;
  for (const key of keys) {
    if (Array.isArray(current) && /^\d+$/.test(key)) {
      current = current[Number(key)];
    } else if (isRecord(current) && Object.hasOwn(current, key)) {
      current = current[key];
    } else {
      return undefined;
    }
  }
  return current;
}

function toText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

// Only scalars: an object or a list substitutes as nothing.
function templateText(value: unknown): string {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    typeof value !== "boolean"
  ) {
    return "";
  }
  return String(value).slice(0, ALERT_TEMPLATE_MAX_CHARS);
}

// Scalars become strings; objects pass through so the schema names the field.
function normalize(value: unknown): unknown {
  if (value === null || value === "") return undefined;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return value;
}

function resolveField(
  field: AlertSourceMappingField,
  scope: Scope,
): unknown | typeof IGNORED {
  let value: unknown;
  if (field.value !== undefined) {
    value = field.value;
  } else if (field.template !== undefined) {
    value = field.template.replace(
      /\{\{\s*([^}\s]+)\s*\}\}/g,
      (_, path: string) => templateText(resolvePath(scope, path)),
    );
  } else if (field.path !== undefined) {
    value = resolvePath(scope, field.path);
  }
  value = normalize(value);

  if (field.map) {
    const key = toText(value);
    const mapped =
      key !== undefined && Object.hasOwn(field.map, key)
        ? field.map[key]
        : undefined;
    if (mapped === ALERT_MAPPING_IGNORE) return IGNORED;
    return mapped ?? field.default;
  }
  return value ?? field.default;
}

function truncate(value: unknown, max: number): unknown {
  return typeof value === "string" ? value.slice(0, max) : value;
}

// A key too long to keep is dropped: cut short, two keys could collide.
function toLabels(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const labels: Record<string, string> = {};
  let count = 0;
  for (const [key, entry] of Object.entries(value)) {
    if (count >= ALERT_LABELS_MAX_ENTRIES) break;
    const text = toText(entry);
    if (text === undefined || key.length > ALERT_LABEL_KEY_MAX_CHARS) continue;
    labels[key] = text.slice(0, ALERT_LABEL_VALUE_MAX_CHARS);
    count += 1;
  }
  return labels;
}

// A provider's long text or odd link shortens or drops the field, not the alert.
function fitBounds(
  candidate: Record<string, unknown>,
): Record<string, unknown> {
  const { title, description, sourceUrl } = candidate;
  return {
    ...candidate,
    title: truncate(title, ALERT_TITLE_MAX_CHARS),
    description: truncate(description, ALERT_DESCRIPTION_MAX_CHARS),
    sourceUrl: alertSourceUrlSchema.safeParse(sourceUrl).success
      ? sourceUrl
      : undefined,
  };
}

function parseNative(candidate: unknown, position: string): NativeAlert {
  const result = nativeAlertSchema.safeParse(candidate);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join(".") || "alert";
  throw new AlertAdapterError(
    `${position}${field}: ${issue?.message ?? "invalid"}`,
  );
}

export function mapEvent(args: {
  mapping: AlertSourceMapping;
  body: unknown;
  headers: Record<string, string>;
}): { alerts: NativeAlert[]; ignored: number } {
  const { mapping, body, headers } = args;

  const root: Scope = { body, headers, item: undefined };
  if (mapping.only) {
    if (toText(resolvePath(root, mapping.only.path)) !== mapping.only.equals) {
      return { alerts: [], ignored: 1 };
    }
  }

  let items: unknown[] = [undefined];
  let overflow = 0;
  if (mapping.iterate) {
    const list = resolvePath(root, mapping.iterate);
    if (!Array.isArray(list)) {
      throw new AlertAdapterError(`${mapping.iterate} is not a list.`);
    }
    items = list.slice(0, ALERT_EVENT_MAX_ITEMS);
    overflow = list.length - items.length;
  }

  const alerts: NativeAlert[] = [];
  let ignored = overflow;
  items.forEach((item, index) => {
    const scope: Scope = { body, headers, item };
    const candidate: Record<string, unknown> = {};
    for (const [name, field] of Object.entries(mapping.fields)) {
      if (!field) continue;
      const value = resolveField(field, scope);
      if (value === IGNORED) {
        ignored += 1;
        return;
      }
      if (value === undefined) continue;
      candidate[name] = name === "labels" ? toLabels(value) : value;
    }
    const position = mapping.iterate ? `${mapping.iterate}.${index}.` : "";
    alerts.push(parseNative(fitBounds(candidate), position));
  });
  return { alerts, ignored };
}
