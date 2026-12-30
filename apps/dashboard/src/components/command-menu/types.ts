import type { IconType } from "@openstatus/icons";

// Shared across lucide + brand icons; keep in sync with the rest of the dashboard.
export type CommandIcon = IconType;

// What each sheet needs when opened from the palette; `command-sheets.tsx`
// renders every one listed here.
type CommandSheetContext = {
  "status-report": { pageId?: number };
  maintenance: { pageId?: number };
  "maintenance-window": { monitorId?: number };
  subscriber: { pageId: number };
  "private-location": Record<never, never>;
  playbook: Record<never, never>;
  "api-key": Record<never, never>;
  webhook: Record<never, never>;
  support: Record<never, never>;
  "status-report-update": { reportId: number };
  "declare-incident": Record<never, never>;
  "alert-source": Record<never, never>;
};

export type CommandSheetName = keyof CommandSheetContext;

export type CommandSheet = {
  [K in keyof CommandSheetContext]: { sheet: K } & CommandSheetContext[K];
}[keyof CommandSheetContext];

export type CommandPage =
  | { type: "monitor"; id: number; name: string }
  | { type: "status-page"; id: number; title: string }
  | { type: "incident"; id: number; title: string };

export function pageLabel(page: CommandPage): string {
  return page.type === "monitor" ? page.name : page.title;
}

export type CommandAction =
  | { type: "navigate"; href: string }
  | { type: "external"; href: string }
  | { type: "sheet"; sheet: CommandSheet }
  | { type: "push"; page: CommandPage }
  | { type: "run"; run: () => void };

export type CommandMenuItem = {
  value: string; // cmdk identity — must stay stable across renders
  label: string;
  description?: string; // muted mono second line
  icon?: CommandIcon;
  keywords?: string[];
  action: CommandAction;
};

export type CommandMenuGroup = {
  heading: string;
  // React key when the heading is user content and could clash with another.
  key?: string;
  items: CommandMenuItem[];
  // Cap shown items while the search input is empty (root entity groups).
  idleLimit?: number;
};
