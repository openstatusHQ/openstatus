import type { Metadata } from "next";

import {
  AuthPanel,
  AuthPanelDescription,
  AuthPanelHeader,
  AuthPanelTitle,
} from "@/components/content/layout/auth-panel";

export const metadata: Metadata = {
  title: "Open OpenStatus On-Call",
  robots: { index: false, follow: false },
};

// Accepts (and deliberately ignores) the OAuth redirect's `code`/`state`
// params: they belong to the app via its deep link, never to this page.
export default function MobileOAuthCallbackPage({
  searchParams: _searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <AuthPanel align="center">
      <AuthPanelHeader>
        <AuthPanelTitle>Open OpenStatus On-Call</AuthPanelTitle>
        <AuthPanelDescription>
          Return to the OpenStatus On-Call app to finish signing in.
        </AuthPanelDescription>
      </AuthPanelHeader>
    </AuthPanel>
  );
}
