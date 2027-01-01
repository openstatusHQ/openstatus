/**
 * Scopes carried by API keys and OAuth grants.
 *
 * Group scopes (`monitors:write`) are the unit of access, on one ladder:
 * `<group>:read` < `<group>:draft` < `<group>:write`. `draft` is `write`
 * minus publishing: it runs internal verbs, and a call to a draftable verb is
 * stored as a draft (docs/DRAFTS.md). `read`, `draft` and `write` are the
 * umbrellas over every group; `read` and `write` are kept for existing keys,
 * Terraform and the CLI. `'*'`
 * is internal-only, synthesized by middleware
 * for super-admin and dev fallbacks. Stored as a JSON array, so adding a
 * value needs no column migration.
 */
export const scopeGroups = [
  "monitors",
  "pages",
  "incidents",
  "notifications",
  "subscribers",
] as const;
export type ScopeGroup = (typeof scopeGroups)[number];

export const scopeLevels = ["read", "draft", "write"] as const;
export type ScopeLevel = (typeof scopeLevels)[number];

export type GroupScope = `${ScopeGroup}:${ScopeLevel}`;

export const groupScopes = [
  "monitors:read",
  "monitors:draft",
  "monitors:write",
  "pages:read",
  "pages:draft",
  "pages:write",
  "incidents:read",
  "incidents:draft",
  "incidents:write",
  "notifications:read",
  "notifications:draft",
  "notifications:write",
  "subscribers:read",
  "subscribers:draft",
  "subscribers:write",
] as const satisfies readonly GroupScope[];

/** Values a caller may set on a key or request in an OAuth `scope` string. */
export const apiKeySettableScopes = [
  "read",
  "draft",
  "write",
  ...groupScopes,
] as const;
export type SettableScope = (typeof apiKeySettableScopes)[number];

/** Values a stored row may hold. */
export const apiKeyScopes = [...apiKeySettableScopes, "*"] as const;
export type Scope = (typeof apiKeyScopes)[number];

/**
 * Scopes a verb or tool may require but no credential can hold. `admin` is
 * satisfied only by `'*'`, which locks keys and grants out of admin verbs by
 * construction. `any` is satisfied by every authenticated credential.
 */
export const requiredOnlyScopes = ["admin", "any"] as const;
export type RequiredScope = Scope | (typeof requiredOnlyScopes)[number];

export function isGroupScope(scope: string): scope is GroupScope {
  return (groupScopes as readonly string[]).includes(scope);
}

export function scopeGroup(scope: string): ScopeGroup | null {
  if (!isGroupScope(scope)) return null;
  return scope.slice(0, scope.indexOf(":")) as ScopeGroup;
}

/** `incidents:draft` → `draft`; null for an umbrella or an unknown string. */
export function scopeLevel(scope: string): ScopeLevel | null {
  if (!isGroupScope(scope)) return null;
  return scope.slice(scope.indexOf(":") + 1) as ScopeLevel;
}

export function isReadScope(scope: RequiredScope): boolean {
  return scope === "read" || scope === "any" || scope.endsWith(":read");
}

/** Presets offered next to Custom on the consent screen and the API key form. */
export const scopePresets = {
  read: ["read"],
  draft: ["draft"],
  write: ["write"],
} as const satisfies Record<string, readonly SettableScope[]>;
export type ScopePreset = keyof typeof scopePresets;
