import { resolveDotPath } from "./path";

function scanPlaceholders(
  template: string,
  onMatch: (rawPath: string) => string,
): string {
  let out = "";
  let cursor = 0;

  while (cursor < template.length) {
    const start = template.indexOf("{{", cursor);
    if (start === -1) {
      out += template.slice(cursor);
      break;
    }

    const end = template.indexOf("}}", start + 2);
    if (end === -1) {
      out += template.slice(cursor);
      break;
    }

    const open = template.lastIndexOf("{{", end - 2);
    const rawPath = template.slice(open + 2, end);

    if (rawPath.length === 0 || rawPath.includes("}")) {
      out += template.slice(cursor, end + 2);
      cursor = end + 2;
      continue;
    }

    out += template.slice(cursor, open);
    out += onMatch(rawPath);
    cursor = end + 2;
  }

  return out;
}

export function extractTemplatePaths(template: string): string[] {
  const paths: string[] = [];
  scanPlaceholders(template, (rawPath) => {
    const path = rawPath.trim();
    if (path) paths.push(path);
    return "";
  });
  return paths;
}

function isPrimitive(
  value: unknown,
): value is string | number | boolean | null | undefined {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function formatTemplateValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.every(isPrimitive)) {
      return value
        .map((item) =>
          item === null || item === undefined ? "" : String(item),
        )
        .join(", ");
    }
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

/**
 * Safely replaces `{{path}}` placeholders using `resolveDotPath`.
 * Never uses `eval` or `Function`, and never formats objects as `"[object Object]"`.
 */
export function renderTemplate(
  template: string,
  root: Record<string, unknown>,
): string {
  return scanPlaceholders(template, (rawPath) => {
    const value = resolveDotPath(root, rawPath.trim());
    return formatTemplateValue(value);
  });
}
