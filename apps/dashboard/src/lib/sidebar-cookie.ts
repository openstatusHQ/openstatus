import { cookies } from "next/headers";

import {
  APP_PANEL_VIEWS,
  type AppPanelView,
  LEGACY_APP_PANEL_COOKIE,
  LEGACY_APP_PANEL_VIEWS,
  appPanelCookie,
} from "./app-panel-cookie";

// Must match the upstream shadcn `SIDEBAR_COOKIE_NAME` default; that constant
// is not exported from `@openstatus/ui`.
export const LEFT_SIDEBAR_COOKIE = "sidebar_state";

export async function getSidebarDefaultOpen(
  cookieName: string,
  fallback: boolean,
) {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(cookieName);
  if (!cookie) return fallback;
  return cookie.value === "true";
}

/** Whether each view's right panel starts open: its cookie, else its default. */
export async function getAppPanelDefaultOpen() {
  const cookieStore = await cookies();
  const legacy = cookieStore.get(LEGACY_APP_PANEL_COOKIE)?.value;
  const open = {} as Record<AppPanelView, boolean>;
  for (const view of Object.keys(APP_PANEL_VIEWS) as AppPanelView[]) {
    const value =
      cookieStore.get(appPanelCookie(view))?.value ??
      (LEGACY_APP_PANEL_VIEWS.has(view) ? legacy : undefined);
    open[view] = value === undefined ? APP_PANEL_VIEWS[view] : value === "true";
  }
  return open;
}
