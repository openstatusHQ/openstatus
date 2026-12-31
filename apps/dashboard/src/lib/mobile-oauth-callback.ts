export const MOBILE_OAUTH_CALLBACK_PATH = "/oauth/mobile/callback";
export const MOBILE_OAUTH_CALLBACK_REQUEST_HEADER =
  "x-openstatus-mobile-oauth-callback";

export const MOBILE_OAUTH_CALLBACK_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
];

export function isMobileOAuthCallbackPath(pathname: string): boolean {
  return pathname === MOBILE_OAUTH_CALLBACK_PATH;
}
