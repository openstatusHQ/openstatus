// Imported by client components: no server-only imports.

/** Each view's panel and whether it starts open; state is remembered per view. */
export const APP_PANEL_VIEWS = {
  incident: true,
  "status-report": true,
  maintenance: true,
  webhook: true,
  playbook: true,
  draft: true,
  "alert-source": true,
  "escalation-path": true,
  monitor: false,
  "status-page": false,
  chat: false,
} as const satisfies Record<string, boolean>;

export type AppPanelView = keyof typeof APP_PANEL_VIEWS;

export const appPanelCookie = (view: AppPanelView) => `app_panel_${view}`;

/** Fallback for a view with no cookie of its own, so stored state carries over. */
export const LEGACY_APP_PANEL_COOKIE = "sidebar_state_right";
export const LEGACY_APP_PANEL_VIEWS: ReadonlySet<AppPanelView> = new Set([
  "monitor",
  "status-page",
  "chat",
]);

export const APP_PANEL_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
