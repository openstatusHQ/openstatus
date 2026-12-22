import { resolveDotPath } from "./path";

const PLACEHOLDER_REGEX = /\{\{([^}]+)\}\}/g;

export function extractTemplatePaths(template: string): string[] {
  const paths: string[] = [];
  PLACEHOLDER_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = PLACEHOLDER_REGEX.exec(template);
  while (match !== null) {
    const path = match[1]?.trim();
    if (path) paths.push(path);
    match = PLACEHOLDER_REGEX.exec(template);
  }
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
  return template.replace(PLACEHOLDER_REGEX, (_full, rawPath: string) => {
    const value = resolveDotPath(root, rawPath.trim());
    return formatTemplateValue(value);
  });
}
