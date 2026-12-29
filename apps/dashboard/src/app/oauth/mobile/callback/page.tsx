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

export default function MobileOAuthCallbackPage() {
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
