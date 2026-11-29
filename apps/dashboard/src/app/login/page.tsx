import { GitHubIcon } from "@openstatus/icons/brand";
import { GoogleIcon } from "@openstatus/icons/brand";
import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { FormRoot } from "@/components/content/form/layout";
import {
  AuthPanel,
  AuthPanelContent,
  AuthPanelDescription,
  AuthPanelHeader,
  AuthPanelNote,
  AuthPanelNoteLink,
  AuthPanelTitle,
} from "@/components/content/layout/auth-panel";
import { signIn } from "@/lib/auth";

import { EmailForm } from "./_components/email-form";
import { LoginButton } from "./_components/login-button";
import { takeRedirectTo } from "./_components/redirect";
import { RedirectToInput } from "./_components/redirect-to-input";
import { searchParamsCache } from "./search-params";

const hasWorkOS = Boolean(
  process.env.AUTH_WORKOS_ID && process.env.AUTH_WORKOS_SECRET,
);

// Auth.js error codes that land on `/login?error=`; anything else stays silent.
const ERROR_MESSAGES: Record<string, string> = {
  AccessDenied:
    "Your SSO login isn't linked to a workspace yet. Contact your workspace admin.",
  Verification:
    "That sign-in link has expired or was already used. Request a new one.",
  Configuration:
    "We couldn't complete your sign-in. Try again or contact support.",
};

export const metadata: Metadata = {
  title: "Sign In",
  description:
    "Sign in to openstatus. Monitor your services and keep your users informed.",
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: "https://app.openstatus.dev/login",
  },
};

export default async function Page(props: {
  searchParams: Promise<SearchParams>;
}) {
  const searchParams = await props.searchParams;
  const { redirectTo, error } = searchParamsCache.parse(searchParams);

  return (
    <AuthPanel>
      <AuthPanelHeader>
        <AuthPanelTitle>Sign In</AuthPanelTitle>
        <AuthPanelDescription>
          Get started now. No credit card required.
        </AuthPanelDescription>
      </AuthPanelHeader>
      {error && Object.hasOwn(ERROR_MESSAGES, error) ? (
        <AuthPanelNote tone="destructive">
          {ERROR_MESSAGES[error]}
        </AuthPanelNote>
      ) : null}
      <AuthPanelContent gap="3">
        <EmailForm redirectTo={redirectTo ?? undefined} sso={hasWorkOS}>
          <FormRoot
            layout="none"
            action={async (formData: FormData) => {
              "use server";
              await signIn("github", {
                redirectTo: await takeRedirectTo(formData),
              });
            }}
          >
            <RedirectToInput redirectTo={redirectTo ?? undefined} />
            <LoginButton type="submit" provider="github" variant="default">
              <GitHubIcon /> Continue with GitHub
            </LoginButton>
          </FormRoot>
          <FormRoot
            layout="none"
            action={async (formData: FormData) => {
              "use server";
              await signIn("google", {
                redirectTo: await takeRedirectTo(formData),
              });
            }}
          >
            <RedirectToInput redirectTo={redirectTo ?? undefined} />
            <LoginButton type="submit" provider="google" variant="default">
              <GoogleIcon /> Continue with Google
            </LoginButton>
          </FormRoot>
          {process.env.AUTH_OIDC_ISSUER ? (
            <FormRoot
              layout="none"
              action={async (formData: FormData) => {
                "use server";
                await signIn("oidc", {
                  redirectTo: await takeRedirectTo(formData),
                });
              }}
            >
              <RedirectToInput redirectTo={redirectTo ?? undefined} />
              <LoginButton type="submit" provider="oidc">
                Continue with {process.env.AUTH_OIDC_NAME ?? "SSO"}
              </LoginButton>
            </FormRoot>
          ) : null}
        </EmailForm>
      </AuthPanelContent>
      <AuthPanelNote>
        By clicking continue, you agree to our{" "}
        <AuthPanelNoteLink href="https://openstatus.dev/legal/terms">
          Terms of Service
        </AuthPanelNoteLink>{" "}
        and{" "}
        <AuthPanelNoteLink href="https://openstatus.dev/legal/privacy">
          Privacy Policy
        </AuthPanelNoteLink>
        .
      </AuthPanelNote>
    </AuthPanel>
  );
}
